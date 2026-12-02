"""La API enciende el movimiento simulado solo si está activado y lo apaga con la aplicación."""

from __future__ import annotations

from types import SimpleNamespace

import pytest
from app.api import dependencias, main
from app.api.configuracion import Settings, obtener_configuracion
from app.api.main import crear_app
from app.api.seguridad import obtener_cliente_jwks
from app.api.simulacion_movimiento import crear_trabajador_movimiento
from app.infraestructura.trabajador_periodico import TrabajadorPeriodico
from fastapi.testclient import TestClient

from tests.api.conftest import instalar_limitador_falso
from tests.unitarios.fakes.repositorios_en_memoria import UnidadDeTrabajoEnMemoria

URL_BASE = "postgresql+psycopg://test:test@localhost:5432/test"


def _settings(*, activa: bool) -> Settings:
    return Settings(
        _env_file=None,
        KEYCLOAK_URL="http://localhost:8080",
        KEYCLOAK_PUBLIC_URL="http://localhost:8080",
        KEYCLOAK_REALM="m3",
        DATABASE_URL=URL_BASE,
        RATE_LIMIT_HMAC_SECRET="test-hmac-secret-shared-by-all-api-tests",
        SIMULACION_MOVIMIENTO_ACTIVA=activa,
    )


class TrabajadorEspia:
    def __init__(self) -> None:
        self.eventos: list[str] = []

    def iniciar(self) -> None:
        self.eventos.append("iniciar")

    def detener(self) -> None:
        self.eventos.append("detener")


def _cliente(uow, settings, cliente_jwks) -> TestClient:
    app = crear_app()
    app.state.settings = settings
    app.dependency_overrides[obtener_cliente_jwks] = lambda: cliente_jwks
    app.dependency_overrides[obtener_configuracion] = lambda: settings
    app.dependency_overrides[dependencias.obtener_unidad_de_trabajo] = lambda: uow
    instalar_limitador_falso(app)
    return TestClient(app)


def test_con_el_movimiento_activo_el_trabajador_arranca_y_se_detiene_con_la_app(
    cliente_jwks: SimpleNamespace, entorno: None, monkeypatch: pytest.MonkeyPatch
) -> None:
    espia = TrabajadorEspia()
    monkeypatch.setattr(main, "crear_trabajador_movimiento", lambda settings: espia)

    with _cliente(UnidadDeTrabajoEnMemoria(), _settings(activa=True), cliente_jwks):
        assert espia.eventos == ["iniciar"]

    assert espia.eventos == ["iniciar", "detener"]


def test_la_fabrica_no_crea_trabajador_con_el_movimiento_apagado() -> None:
    assert crear_trabajador_movimiento(_settings(activa=False)) is None


def test_la_fabrica_crea_un_trabajador_sin_iniciarlo_con_el_movimiento_activo(
    entorno: None,
) -> None:
    trabajador = crear_trabajador_movimiento(_settings(activa=True))

    assert isinstance(trabajador, TrabajadorPeriodico)
    assert trabajador.activo is False
    trabajador.detener()
