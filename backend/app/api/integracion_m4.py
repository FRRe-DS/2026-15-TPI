"""Arma el envío de avisos a M4 a partir de la configuración."""

from __future__ import annotations

from datetime import timedelta
from threading import Event

import httpx2

from app.api.configuracion import Settings
from app.api.dependencias import RelojDelSistema, fabrica_de_sesiones
from app.aplicacion.casos_de_uso.enviar_avisos_m4 import EnviarAvisosM4
from app.aplicacion.casos_de_uso.purgar_avisos_m4 import PurgarAvisosM4
from app.aplicacion.casos_de_uso.vuelta_del_outbox_m4 import VueltaDelOutboxM4
from app.infraestructura.m1.token import ProveedorDeTokenM1
from app.infraestructura.m4.cliente_http import ClienteM4Http
from app.infraestructura.repositorios.sql_unidad_de_trabajo import SqlUnidadDeTrabajo
from app.infraestructura.trabajador_periodico import TrabajadorPeriodico

TAMANO_DEL_LOTE = 20
# Por aviso: un PUT y un pedido de token, y otros dos si M4 contesta 401.
TIMEOUTS_POR_AVISO = 4
MARGEN_DE_LA_RESERVA = timedelta(seconds=10)
RESERVA_MINIMA = timedelta(seconds=60)


def reserva_del_lote(timeout_segundos: float) -> timedelta:
    """Cuánto reservar un lote: su peor caso, para que otra instancia no lo retome a medias."""
    peor_caso = timedelta(seconds=TAMANO_DEL_LOTE * TIMEOUTS_POR_AVISO * timeout_segundos)
    return max(RESERVA_MINIMA, peor_caso + MARGEN_DE_LA_RESERVA)


def crear_trabajador_avisos_m4(settings: Settings) -> TrabajadorPeriodico | None:
    """Devuelve el trabajador sin iniciar, o None si la integración con M4 está apagada."""
    if not settings.integracion_m4_habilitada:
        return None
    assert settings.M4_BASE_URL is not None
    assert settings.M1_TOKEN_URL is not None
    assert settings.M1_CLIENT_ID is not None
    assert settings.M1_CLIENT_SECRET is not None
    http = httpx2.Client(timeout=settings.M4_TIMEOUT_SEGUNDOS)
    tokens = ProveedorDeTokenM1(
        settings.M1_TOKEN_URL,
        settings.M1_CLIENT_ID,
        settings.M1_CLIENT_SECRET.get_secret_value(),
        http=http,
    )
    sesiones = fabrica_de_sesiones()
    reloj = RelojDelSistema()
    parada = Event()
    caso = VueltaDelOutboxM4(
        EnviarAvisosM4(
            SqlUnidadDeTrabajo(sesiones),
            ClienteM4Http(settings.M4_BASE_URL, tokens, http=http),
            reloj,
            tamano_lote=TAMANO_DEL_LOTE,
            reserva=reserva_del_lote(settings.M4_TIMEOUT_SEGUNDOS),
            debe_detenerse=parada.is_set,
        ),
        PurgarAvisosM4(SqlUnidadDeTrabajo(sesiones), reloj),
    )
    return TrabajadorPeriodico(
        caso,
        intervalo_segundos=settings.M4_INTERVALO_SEGUNDOS,
        al_detener=http.close,
        parada=parada,
        nombre="avisos-m4",
    )
