"""Arma el envío de avisos a M4 a partir de la configuración."""

from __future__ import annotations

import httpx2

from app.api.configuracion import Settings
from app.api.dependencias import RelojDelSistema, _fabrica_de_sesiones
from app.aplicacion.casos_de_uso.enviar_avisos_m4 import EnviarAvisosM4
from app.infraestructura.m1.token import ProveedorDeTokenM1
from app.infraestructura.m4.cliente_http import ClienteM4Http
from app.infraestructura.m4.trabajador import TrabajadorAvisosM4
from app.infraestructura.repositorios.sql_unidad_de_trabajo import SqlUnidadDeTrabajo


def crear_trabajador_avisos_m4(settings: Settings) -> TrabajadorAvisosM4 | None:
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
    caso = EnviarAvisosM4(
        SqlUnidadDeTrabajo(_fabrica_de_sesiones()),
        ClienteM4Http(settings.M4_BASE_URL, tokens, http=http),
        RelojDelSistema(),
    )
    return TrabajadorAvisosM4(
        caso, intervalo_segundos=settings.M4_INTERVALO_SEGUNDOS, al_detener=http.close
    )
