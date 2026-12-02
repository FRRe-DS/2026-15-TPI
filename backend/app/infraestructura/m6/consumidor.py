"""Consumidor RabbitMQ de eventos de viaje publicados por M6."""

from __future__ import annotations

import json
import logging
from datetime import UTC, datetime
from threading import Event, Thread
from uuid import UUID

from app.dominio.evento_viaje_m6 import EventoViajeM6, TipoEventoViajeM6

logger = logging.getLogger(__name__)

_TIPOS_POR_EVENT_TYPE = {
    "TripCreated": TipoEventoViajeM6.TRIP_CREATED,
    "DriverArrived": TipoEventoViajeM6.TRIP_ARRIVED,
    "TripStarted": TipoEventoViajeM6.TRIP_STARTED,
    "TripCompleted": TipoEventoViajeM6.TRIP_COMPLETED,
    "TripCancelled": TipoEventoViajeM6.TRIP_CANCELLED,
}


class ConsumidorEventosM6:
    def __init__(
        self,
        *,
        amqp_url: str,
        exchange: str,
        queue: str,
        routing_keys: list[str],
        crear_caso: callable,
        prefetch: int = 20,
    ) -> None:
        self._amqp_url = amqp_url
        self._exchange = exchange
        self._queue = queue
        self._routing_keys = routing_keys
        self._crear_caso = crear_caso
        self._prefetch = prefetch
        self._detener = Event()
        self._listo = Event()
        self._hilo: Thread | None = None

    @property
    def activo(self) -> bool:
        return self._hilo is not None and self._hilo.is_alive()

    @property
    def listo(self) -> bool:
        """Indica si la conexión actual ya declaró la topología y consume."""
        return self.activo and self._listo.is_set()

    def esperar_listo(self, timeout: float = 10.0) -> bool:
        """Espera a que la topología esté declarada antes de publicar eventos."""
        return self._listo.wait(timeout)

    def iniciar(self) -> None:
        if self._hilo is not None:
            raise RuntimeError("El consumidor M6 ya est? iniciado")
        self._detener.clear()
        self._listo.clear()
        self._hilo = Thread(target=self._correr, name="eventos-m6", daemon=True)
        self._hilo.start()

    def detener(self) -> None:
        self._detener.set()
        self._listo.clear()
        if self._hilo is not None:
            self._hilo.join(timeout=10)
            if not self._hilo.is_alive():
                self._hilo = None

    def _correr(self) -> None:
        while not self._detener.is_set():
            try:
                self._consumir()
            except Exception:
                self._listo.clear()
                logger.exception("Fall? el consumidor de eventos M6; reintentando")
                self._detener.wait(2)

    def _consumir(self) -> None:
        import pika

        self._listo.clear()
        params = pika.URLParameters(self._amqp_url)
        conexion = pika.BlockingConnection(params)
        canal = conexion.channel()
        canal.basic_qos(prefetch_count=self._prefetch)
        canal.exchange_declare(exchange=self._exchange, exchange_type="topic", durable=True)
        dlq = f"{self._queue}.dlq"
        canal.queue_declare(queue=dlq, durable=True)
        canal.queue_declare(
            queue=self._queue,
            durable=True,
            arguments={
                "x-dead-letter-exchange": "",
                "x-dead-letter-routing-key": dlq,
            },
        )
        for key in self._routing_keys:
            canal.queue_bind(queue=self._queue, exchange=self._exchange, routing_key=key)
        self._listo.set()

        for metodo, _props, cuerpo in canal.consume(self._queue, inactivity_timeout=1):
            if self._detener.is_set():
                break
            if metodo is None:
                continue
            try:
                evento = parsear_evento_m6(cuerpo, routing_key=metodo.routing_key)
                caso = self._crear_caso()
                caso.ejecutar(evento)
                canal.basic_ack(delivery_tag=metodo.delivery_tag)
            except Exception:
                logger.exception(
                    "No se pudo procesar evento M6; se env?a a DLQ/requeue seg?n broker"
                )
                canal.basic_nack(delivery_tag=metodo.delivery_tag, requeue=False)
        try:
            canal.cancel()
            conexion.close()
        except Exception:
            logger.debug("Cierre del consumidor M6 con error ignorado", exc_info=True)


def _uuid(valor, campo: str) -> UUID:
    try:
        return UUID(str(valor))
    except Exception as exc:
        raise ValueError(f"{campo} inv?lido") from exc


def _uuid_opt(valor) -> UUID | None:
    if valor in (None, ""):
        return None
    return UUID(str(valor))


def _dt(valor) -> datetime:
    if isinstance(valor, datetime):
        return valor.astimezone(UTC) if valor.tzinfo else valor.replace(tzinfo=UTC)
    texto = str(valor)
    if texto.endswith("Z"):
        texto = texto[:-1] + "+00:00"
    dt = datetime.fromisoformat(texto)
    return dt.astimezone(UTC) if dt.tzinfo else dt.replace(tzinfo=UTC)


def _tipo_evento(valor: object, routing_key: str | None) -> TipoEventoViajeM6:
    if isinstance(valor, str) and valor in _TIPOS_POR_EVENT_TYPE:
        return _TIPOS_POR_EVENT_TYPE[valor]
    crudo = str(valor or routing_key)
    if crudo in _TIPOS_POR_EVENT_TYPE:
        return _TIPOS_POR_EVENT_TYPE[crudo]
    return TipoEventoViajeM6(crudo)


def parsear_evento_m6(cuerpo: bytes, *, routing_key: str | None = None) -> EventoViajeM6:
    mensaje = json.loads(cuerpo.decode("utf-8"))
    if not isinstance(mensaje, dict):
        raise ValueError("Evento M6 inv?lido")

    # Contrato M6: EventEnvelope {eventId,eventType,occurredAt,tripId,payload,...}
    # Tambi?n toleramos variantes planas por robustez de integraci?n.
    payload = mensaje.get("payload")
    datos = payload if isinstance(payload, dict) else {}
    fuente = {**datos, **mensaje}  # el sobre manda para ids/tipo/fechas

    tipo = _tipo_evento(fuente.get("eventType") or fuente.get("type"), routing_key)
    event_id = _uuid(fuente.get("eventId") or fuente.get("event_id"), "eventId")
    trip_id = _uuid(fuente.get("tripId") or fuente.get("trip_id"), "tripId")
    driver_id = _uuid(fuente.get("driverId") or fuente.get("driver_id"), "driverId")
    ocurrido = _dt(fuente.get("occurredAt") or fuente.get("timestamp") or fuente.get("occurred_at"))

    return EventoViajeM6(
        event_id=event_id,
        tipo=tipo,
        ocurrido_en=ocurrido,
        trip_id=trip_id,
        request_id=_uuid_opt(fuente.get("requestId") or fuente.get("request_id")),
        driver_id=driver_id,
        client_id=_uuid_opt(fuente.get("clientId") or fuente.get("client_id")),
        vehicle_id=_uuid_opt(fuente.get("vehicleId") or fuente.get("vehicle_id")),
        vehicle_type=fuente.get("vehicleType") or fuente.get("vehicle_type"),
        reservation_id=_uuid_opt(fuente.get("reservationId") or fuente.get("reservation_id")),
        payload=mensaje,
    )
