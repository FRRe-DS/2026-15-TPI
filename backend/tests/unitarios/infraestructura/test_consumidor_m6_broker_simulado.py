import json
import sys
import types
from uuid import uuid4

from app.dominio.evento_viaje_m6 import TipoEventoViajeM6


class _Metodo:
    def __init__(self, delivery_tag, routing_key):
        self.delivery_tag = delivery_tag
        self.routing_key = routing_key


class _Canal:
    def __init__(self, mensajes, detener=None):
        self._mensajes = list(mensajes)
        self._detener = detener
        self.acks = []
        self.nacks = []
        self.qos = None
        self.exchanges = []
        self.queues = []
        self.binds = []
        self.cancelled = False

    def basic_qos(self, prefetch_count):
        self.qos = prefetch_count

    def exchange_declare(self, exchange, exchange_type, durable):
        self.exchanges.append((exchange, exchange_type, durable))

    def queue_declare(self, queue, durable, arguments=None):
        self.queues.append((queue, durable, arguments))

    def queue_bind(self, queue, exchange, routing_key):
        self.binds.append((queue, exchange, routing_key))

    def consume(self, queue, inactivity_timeout=1):
        yield from self._mensajes
        if self._detener is not None:
            self._detener.set()
        yield (None, None, None)

    def basic_ack(self, delivery_tag):
        self.acks.append(delivery_tag)

    def basic_nack(self, delivery_tag, requeue=False):
        self.nacks.append((delivery_tag, requeue))

    def cancel(self):
        self.cancelled = True


class _Conexion:
    def __init__(self, canal):
        self.canal = canal
        self.closed = False

    def channel(self):
        return self.canal

    def close(self):
        self.closed = True


class _CasoEspia:
    def __init__(self):
        self.eventos = []

    def ejecutar(self, evento):
        self.eventos.append(evento)
        return types.SimpleNamespace(aplicado=True, duplicado=False, ignorado=False)


def test_consumidor_procesa_ackea_y_declara_topologia(monkeypatch):
    from app.infraestructura.m6 import consumidor as mod

    cuerpo = json.dumps(
        {
            "eventId": str(uuid4()),
            "eventType": "TripCreated",
            "eventVersion": 1,
            "occurredAt": "2026-10-08T12:00:00Z",
            "tripId": str(uuid4()),
            "payload": {
                "requestId": str(uuid4()),
                "clientId": str(uuid4()),
                "driverId": str(uuid4()),
                "vehicleId": str(uuid4()),
                "vehicleType": "AUTO",
            },
        }
    ).encode()

    caso = _CasoEspia()
    c = mod.ConsumidorEventosM6(
        amqp_url="amqp://guest:guest@localhost:5672/",
        exchange="m6.events",
        queue="m3.viajes",
        routing_keys=["trip.created", "trip.completed"],
        crear_caso=lambda: caso,
        prefetch=7,
    )
    canal = _Canal([(_Metodo(1, "trip.created"), None, cuerpo)], detener=c._detener)
    fake_pika = types.SimpleNamespace(
        URLParameters=lambda url: ("params", url),
        BlockingConnection=lambda params: _Conexion(canal),
    )
    monkeypatch.setitem(sys.modules, "pika", fake_pika)

    c._consumir()

    assert canal.qos == 7
    assert ("m6.events", "topic", True) in canal.exchanges
    assert ("m3.viajes.dlq", True, None) in canal.queues
    assert any(
        q == "m3.viajes" and args["x-dead-letter-routing-key"] == "m3.viajes.dlq"
        for q, _, args in canal.queues
    )
    assert ("m3.viajes", "m6.events", "trip.created") in canal.binds
    assert canal.acks == [1]
    assert canal.nacks == []
    assert len(caso.eventos) == 1
    assert caso.eventos[0].tipo is TipoEventoViajeM6.TRIP_CREATED


def test_consumidor_nackea_sin_requeue_si_falla_procesamiento(monkeypatch):
    from app.infraestructura.m6 import consumidor as mod

    c = mod.ConsumidorEventosM6(
        amqp_url="amqp://x",
        exchange="m6.events",
        queue="m3.viajes",
        routing_keys=["trip.completed"],
        crear_caso=lambda: (_ for _ in ()).throw(RuntimeError("no")),
    )
    canal = _Canal([(_Metodo(9, "trip.completed"), None, b"not-json")], detener=c._detener)
    fake_pika = types.SimpleNamespace(
        URLParameters=lambda url: url,
        BlockingConnection=lambda params: _Conexion(canal),
    )
    monkeypatch.setitem(sys.modules, "pika", fake_pika)

    c._consumir()

    assert canal.acks == []
    assert canal.nacks == [(9, False)]
