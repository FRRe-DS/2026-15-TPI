"""Arma el hilo que mueve la ubicación simulada de los conductores a partir de la configuración."""

from __future__ import annotations

import random
from datetime import timedelta

from app.api.configuracion import Settings
from app.api.dependencias import RelojDelSistema, fabrica_de_sesiones
from app.aplicacion.casos_de_uso.mover_conductores import MoverConductores
from app.infraestructura.repositorios.sql_unidad_de_trabajo import SqlUnidadDeTrabajo
from app.infraestructura.trabajador_periodico import TrabajadorPeriodico

# El hilo mira la base cada segundo: cada conductor se mueve cuando le toca por su intervalo.
ESPERA_MAXIMA_ENTRE_VUELTAS_SEGUNDOS = 1


def crear_trabajador_movimiento(settings: Settings) -> TrabajadorPeriodico | None:
    """Devuelve el trabajador sin iniciar, o None si el movimiento está apagado."""
    if not settings.SIMULACION_MOVIMIENTO_ACTIVA:
        return None
    intervalo = settings.SIMULACION_INTERVALO_SEGUNDOS
    caso = MoverConductores(
        SqlUnidadDeTrabajo(fabrica_de_sesiones()),
        RelojDelSistema(),
        random.Random(),
        intervalo=timedelta(seconds=intervalo),
        velocidad_merodeo_kmh=settings.SIMULACION_VELOCIDAD_MERODEO_KMH,
        velocidad_viaje_kmh=settings.SIMULACION_VELOCIDAD_VIAJE_KMH,
        avisar_a_m4=settings.integracion_m4_habilitada,
    )
    return TrabajadorPeriodico(
        caso,
        intervalo_segundos=min(intervalo, ESPERA_MAXIMA_ENTRE_VUELTAS_SEGUNDOS),
        nombre="simulacion-ubicacion",
    )
