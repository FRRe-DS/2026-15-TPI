"""La API enciende el envío a M4 solo si está configurado y encola al hacer PATCH /estado."""

from __future__ import annotations

from types import SimpleNamespace

import pytest
from app.api import dependencias, main
from app.api.configuracion import Settings, obtener_configuracion
from app.api.integracion_m4 import crear_trabajador_avisos_m4, reserva_del_lote
from app.api.main import crear_app
from app.api.seguridad import obtener_cliente_jwks
from app.dominio.aviso_m4 import TipoAviso
from app.dominio.conductor import Conductor, EstadoConductor
from app.dominio.habilitacion import EstadoHabilitacion
from app.infraestructura.trabajador_periodico import TrabajadorPeriodico
from fastapi.testclient import TestClient

from tests.api.conftest import instalar_limitador_falso
from tests.unitarios.fakes.repositorios_en_memoria import UnidadDeTrabajoEnMemoria

URL_BASE = "postgresql+psycopg://test:test@localhost:5432/test"


def _settings(*, con_m4: bool) -> Settings:
    datos = {
        "KEYCLOAK_URL": "http://localhost:8080",
        "KEYCLOAK_PUBLIC_URL": "http://localhost:8080",
        "KEYCLOAK_REALM": "m3",
        "DATABASE_URL": URL_BASE,
        "RATE_LIMIT_HMAC_SECRET": "test-hmac-secret-shared-by-all-api-tests",
    }
    if con_m4:
        datos |= {
            "M4_BASE_URL": "http://m4:8080",
            "M1_TOKEN_URL": "http://m1:8080/token",
            "M1_CLIENT_ID": "grupo-15",
            "M1_CLIENT_SECRET": "secreto-de-prueba",
        }
    return Settings(_env_file=None, **datos)


class TrabajadorEspia:
    def __init__(self) -> None:
        self.eventos: list[str] = []

    def iniciar(self) -> None:
        self.eventos.append("iniciar")

    def detener(self) -> None:
        self.eventos.append("detener")


@pytest.fixture
def espia(monkeypatch: pytest.MonkeyPatch) -> TrabajadorEspia:
    espia = TrabajadorEspia()
    monkeypatch.setattr(main, "crear_trabajador_avisos_m4", lambda settings: espia)
    return espia


@pytest.fixture
def uow() -> UnidadDeTrabajoEnMemoria:
    return UnidadDeTrabajoEnMemoria()


def _cliente(uow, settings, cliente_jwks, entorno) -> TestClient:
    app = crear_app()
    app.state.settings = settings
    app.dependency_overrides[obtener_cliente_jwks] = lambda: cliente_jwks
    app.dependency_overrides[obtener_configuracion] = lambda: settings
    app.dependency_overrides[dependencias.obtener_unidad_de_trabajo] = lambda: uow
    instalar_limitador_falso(app)
    return TestClient(app)


def _conductor_desconectado(uow) -> Conductor:
    conductor = Conductor.crear(
        dni="30123456",
        nombre="Ana",
        apellido="Perez",
        telefono="+54 379 4000000",
        email="ana@example.com",
    )
    conductor.habilitacion = EstadoHabilitacion.APROBADA
    conductor.estado = EstadoConductor.DESCONECTADO
    guardado = uow.conductores.guardar(conductor)
    uow.commit()
    return guardado


@pytest.mark.parametrize("con_m4", [True, False])
def test_el_patch_de_estado_encola_avisos_solo_con_m4_configurado(
    uow, cliente_jwks: SimpleNamespace, entorno: None, headers_operador, espia, con_m4: bool
) -> None:
    conductor = _conductor_desconectado(uow)

    with _cliente(uow, _settings(con_m4=con_m4), cliente_jwks, entorno) as cliente:
        respuesta = cliente.patch(
            f"/api/v1/conductores/{conductor.id}/estado",
            json={"estado": "CONECTADO"},
            headers=headers_operador,
        )

    assert respuesta.status_code == 200, respuesta.text
    tipos = [a.tipo for a in uow.avisos_m4.listar_por_conductor(conductor.id)]
    assert tipos == ([TipoAviso.ESTADO_OPERATIVO, TipoAviso.UBICACION] if con_m4 else [])


def test_con_m4_configurado_el_trabajador_arranca_y_se_detiene_con_la_app(
    uow, cliente_jwks: SimpleNamespace, entorno: None, espia: TrabajadorEspia
) -> None:
    with _cliente(uow, _settings(con_m4=True), cliente_jwks, entorno):
        assert espia.eventos == ["iniciar"]

    assert espia.eventos == ["iniciar", "detener"]


def test_sin_trabajador_la_app_arranca_igual(
    uow, cliente_jwks: SimpleNamespace, entorno: None, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(main, "crear_trabajador_avisos_m4", lambda settings: None)

    with _cliente(uow, _settings(con_m4=False), cliente_jwks, entorno) as cliente:
        assert cliente.get("/salud").status_code == 200


def test_la_fabrica_no_crea_trabajador_con_m4_apagado() -> None:
    assert crear_trabajador_avisos_m4(_settings(con_m4=False)) is None


def test_la_fabrica_crea_un_trabajador_sin_iniciarlo_con_m4_encendido(entorno: None) -> None:
    trabajador = crear_trabajador_avisos_m4(_settings(con_m4=True))

    assert isinstance(trabajador, TrabajadorPeriodico)
    assert trabajador.activo is False
    trabajador.detener()


@pytest.mark.parametrize("timeout, minimo", [(0.5, 60), (5, 400), (10, 800)])
def test_la_reserva_del_lote_cubre_el_peor_caso_de_un_m4_que_no_responde(timeout, minimo) -> None:
    # Cada aviso puede gastar un timeout por cada PUT y por cada pedido de token, y se reintenta
    # una vez tras un 401: unos cuatro timeouts por aviso. Una reserva menor deja que otra
    # instancia retome avisos que la primera todavía está enviando.
    assert reserva_del_lote(timeout).total_seconds() >= minimo
