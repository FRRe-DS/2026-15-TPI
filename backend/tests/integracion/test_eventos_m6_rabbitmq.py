from __future__ import annotations

import json
import time
from datetime import UTC, datetime
from urllib.parse import quote
from uuid import uuid4

import pika
import pytest
from app.api.dependencias import RelojDelSistema
from app.aplicacion.casos_de_uso.procesar_evento_viaje_m6 import ProcesarEventoViajeM6
from app.dominio.conductor import Conductor, EstadoConductor
from app.dominio.habilitacion import EstadoHabilitacion
from app.infraestructura.m6.consumidor import ConsumidorEventosM6
from app.infraestructura.repositorios.sql_unidad_de_trabajo import SqlUnidadDeTrabajo
from testcontainers.community.rabbitmq import RabbitMqContainer

pytestmark = pytest.mark.integration


def _url_amqp(rabbit: RabbitMqContainer) -> str:
    parametros = rabbit.get_connection_params()
    usuario = quote(parametros.credentials.username, safe="")
    clave = quote(parametros.credentials.password, safe="")
    vhost = quote(parametros.virtual_host, safe="")
    return f"amqp://{usuario}:{clave}@{parametros.host}:{parametros.port}/{vhost}"


def _esperar(condicion, timeout=10.0):
    limite = time.time() + timeout
    while time.time() < limite:
        if condicion():
            return True
        time.sleep(0.1)
    return False


def _publicar(url, exchange, routing_key, payload):
    params = pika.URLParameters(url)
    conexion = pika.BlockingConnection(params)
    canal = conexion.channel()
    canal.exchange_declare(exchange=exchange, exchange_type="topic", durable=True)
    canal.basic_publish(
        exchange=exchange,
        routing_key=routing_key,
        body=json.dumps(payload).encode(),
        properties=pika.BasicProperties(delivery_mode=2, content_type="application/json"),
    )
    conexion.close()


def _sembrar_conductor_ocupado(fabrica_sesiones):
    with SqlUnidadDeTrabajo(fabrica_sesiones) as uow:
        conductor = Conductor.crear(
            dni="30123456",
            nombre="Ana",
            apellido="Perez",
            telefono="+54 379 4000000",
            email="ana@example.com",
        )
        conductor.habilitacion = EstadoHabilitacion.APROBADA
        conductor.estado = EstadoConductor.OCUPADO
        conductor.fecha_ultimo_cambio_estado = datetime(2026, 6, 15, 12, 0, tzinfo=UTC)
        guardado = uow.conductores.guardar(conductor)
        # veh?culo activo aprobado para poder quedar DISPONIBLE
        from app.dominio.vehiculo import TipoServicio, TipoVehiculo, Vehiculo

        vehiculo = Vehiculo.crear(
            tipo=TipoVehiculo.AUTO,
            patente="AB123CD",
            marca="Toyota",
            modelo="Etios",
            anio=2019,
            tipos_servicio=[TipoServicio.PASAJEROS],
        )
        vehiculo.id_conductor = guardado.id
        vehiculo.habilitacion = EstadoHabilitacion.APROBADA
        vehiculo = uow.vehiculos.guardar(vehiculo)
        guardado.id_vehiculo_activo = vehiculo.id
        uow.conductores.guardar(guardado)
        uow.commit()
        return guardado.id


def test_consumidor_m6_con_rabbitmq_real_deduplica_y_aplica(fabrica_sesiones, sesion_bd):
    trip_id = str(uuid4())
    event_created = str(uuid4())
    event_completed = str(uuid4())

    with RabbitMqContainer("rabbitmq:3.13-management-alpine") as rabbit:
        url = _url_amqp(rabbit)
        id_conductor = _sembrar_conductor_ocupado(fabrica_sesiones)

        def crear_caso():
            return ProcesarEventoViajeM6(
                SqlUnidadDeTrabajo(fabrica_sesiones),
                RelojDelSistema(),
                latitud_simulada=-27.4511,
                longitud_simulada=-58.9867,
                avisar_a_m4=False,
            )

        consumidor = ConsumidorEventosM6(
            amqp_url=url,
            exchange="m6.events",
            queue="m3.viajes",
            routing_keys=[
                "trip.created",
                "trip.arrived",
                "trip.started",
                "trip.completed",
                "trip.cancelled",
            ],
            crear_caso=crear_caso,
            prefetch=10,
        )
        consumidor.iniciar()
        assert consumidor.esperar_listo(10), "El consumidor M6 no quedó listo"
        try:
            _publicar(
                url,
                "m6.events",
                "trip.created",
                {
                    "eventId": event_created,
                    "eventType": "TripCreated",
                    "eventVersion": 1,
                    "occurredAt": "2026-10-08T12:00:00Z",
                    "tripId": trip_id,
                    "payload": {
                        "requestId": str(uuid4()),
                        "clientId": str(uuid4()),
                        "driverId": str(id_conductor),
                        "vehicleId": str(uuid4()),
                        "vehicleType": "AUTO",
                    },
                },
            )

            def tiene_viaje_activo():
                with SqlUnidadDeTrabajo(fabrica_sesiones) as uow:
                    c = uow.conductores.obtener(id_conductor)
                    return c is not None and str(c.id_viaje_activo) == trip_id

            assert _esperar(tiene_viaje_activo), "trip.created no asign? viaje activo"

            payload_completed = {
                "eventId": event_completed,
                "eventType": "TripCompleted",
                "eventVersion": 1,
                "occurredAt": "2026-10-08T12:20:00Z",
                "tripId": trip_id,
                "payload": {
                    "clientId": str(uuid4()),
                    "driverId": str(id_conductor),
                    "vehicleId": str(uuid4()),
                    "vehicleType": "AUTO",
                    "closure": {"distanceKm": 3.2, "durationSeconds": 900},
                    "startedAt": "2026-10-08T12:05:00Z",
                    "completedAt": "2026-10-08T12:20:00Z",
                    "durationMinutes": 15,
                },
            }
            _publicar(url, "m6.events", "trip.completed", payload_completed)
            _publicar(url, "m6.events", "trip.completed", payload_completed)  # redelivery/duplicado

            def quedo_disponible():
                with SqlUnidadDeTrabajo(fabrica_sesiones) as uow:
                    c = uow.conductores.obtener(id_conductor)
                    return (
                        c is not None
                        and c.estado is EstadoConductor.DISPONIBLE
                        and c.id_viaje_activo is None
                    )

            assert _esperar(quedo_disponible), "trip.completed no dej? DISPONIBLE"
        finally:
            consumidor.detener()
