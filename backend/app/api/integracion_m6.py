"""Arma el consumidor de eventos de viaje de M6 a partir de la configuraci?n."""

from __future__ import annotations

from app.api.configuracion import Settings
from app.api.dependencias import RelojDelSistema, fabrica_de_sesiones
from app.aplicacion.casos_de_uso.procesar_evento_viaje_m6 import ProcesarEventoViajeM6
from app.infraestructura.m6.consumidor import ConsumidorEventosM6
from app.infraestructura.repositorios.sql_unidad_de_trabajo import SqlUnidadDeTrabajo


def crear_consumidor_eventos_m6(settings: Settings) -> ConsumidorEventosM6 | None:
    if not settings.integracion_m6_eventos_habilitada:
        return None
    assert settings.M6_EVENTOS_AMQP_URL is not None

    sesiones = fabrica_de_sesiones()
    reloj = RelojDelSistema()

    def crear_caso() -> ProcesarEventoViajeM6:
        return ProcesarEventoViajeM6(
            SqlUnidadDeTrabajo(sesiones),
            reloj,
            latitud_simulada=settings.UBICACION_SIMULADA_LATITUD,
            longitud_simulada=settings.UBICACION_SIMULADA_LONGITUD,
            avisar_a_m4=settings.integracion_m4_habilitada,
        )

    return ConsumidorEventosM6(
        amqp_url=settings.M6_EVENTOS_AMQP_URL,
        exchange=settings.M6_EVENTOS_EXCHANGE,
        queue=settings.M6_EVENTOS_QUEUE,
        routing_keys=settings.m6_eventos_routing_keys,
        crear_caso=crear_caso,
        prefetch=settings.M6_EVENTOS_PREFETCH,
    )
