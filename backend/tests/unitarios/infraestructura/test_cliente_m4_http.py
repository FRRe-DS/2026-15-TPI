"""Cliente HTTP de M4: arma los PUT del contrato y traduce cada respuesta a un veredicto.

ProveedorDeTokenM1(url, client_id, client_secret, *, http, ahora=...) -> .token(), .invalidar()
ClienteM4Http(base_url, tokens, *, http) -> .enviar(aviso) -> ResultadoEnvio
"""

import json
from datetime import UTC, datetime, timedelta

import httpx2
import pytest
from app.aplicacion.puertos.cliente_m4 import Veredicto
from app.dominio.aviso_m4 import (
    TipoAviso,
    aviso_de_estado_operativo,
    aviso_de_ubicacion,
)
from app.dominio.conductor import Conductor, EstadoConductor
from app.infraestructura.m1.token import ProveedorDeTokenM1
from app.infraestructura.m4.cliente_http import ClienteM4Http

from tests.ids import uid

AHORA = datetime(2026, 12, 1, 15, 4, 5, 123456, tzinfo=UTC)
BASE = "http://m4.test"
URL_TOKEN = "http://m1.test/realms/ds-2026-realm/protocol/openid-connect/token"


def _conductor() -> Conductor:
    conductor = Conductor(
        dni="30123456",
        nombre="Ana",
        apellido="Gomez",
        telefono="+5491100000000",
        email="ana@example.com",
        estado=EstadoConductor.DISPONIBLE,
        id=uid(1),
    )
    conductor.fijar_ubicacion(-27.4511, -58.9867, AHORA)
    return conductor


class M1yM4Falsos:
    """Un M1 que entrega tokens y un M4 que responde lo indicado; anota lo que recibe."""

    def __init__(self, *respuestas_m4: httpx2.Response | Exception) -> None:
        self._respuestas = list(respuestas_m4)
        self.pedidos_m4: list[httpx2.Request] = []
        self.pedidos_token: list[httpx2.Request] = []
        self.tokens_emitidos = 0
        self.vence_en = 300

    def __call__(self, pedido: httpx2.Request) -> httpx2.Response:
        if str(pedido.url) == URL_TOKEN:
            self.pedidos_token.append(pedido)
            self.tokens_emitidos += 1
            return httpx2.Response(
                200,
                json={"access_token": f"token-{self.tokens_emitidos}", "expires_in": self.vence_en},
            )
        self.pedidos_m4.append(pedido)
        respuesta = self._respuestas.pop(0) if self._respuestas else httpx2.Response(200)
        if isinstance(respuesta, Exception):
            raise respuesta
        return respuesta


def _armar(*respuestas_m4):
    falsos = M1yM4Falsos(*respuestas_m4)
    http = httpx2.Client(transport=httpx2.MockTransport(falsos))
    reloj = {"ahora": AHORA}
    tokens = ProveedorDeTokenM1(
        URL_TOKEN, "grupo-15", "secreto", http=http, ahora=lambda: reloj["ahora"]
    )
    return ClienteM4Http(BASE, tokens, http=http), falsos, reloj


def _problema(estado: int, code: str) -> httpx2.Response:
    return httpx2.Response(
        estado,
        headers={"content-type": "application/problem+json"},
        json={"type": "about:blank", "title": "x", "status": estado, "code": code},
    )


def test_el_estado_operativo_va_en_un_put_con_event_id_y_timestamp() -> None:
    cliente, m4, _ = _armar(httpx2.Response(200))
    aviso = aviso_de_estado_operativo(_conductor(), AHORA)

    resultado = cliente.enviar(aviso)

    [pedido] = m4.pedidos_m4
    assert pedido.method == "PUT"
    assert str(pedido.url) == f"{BASE}/api/v1/conductores/{uid(1)}/estado-operativo"
    assert json.loads(pedido.content) == {
        "event_id": str(aviso.id_evento),
        "connected": True,
        "available": True,
        "timestamp_evento": "2026-12-01T15:04:05.123456Z",
    }
    assert pedido.headers["authorization"] == "Bearer token-1"
    assert pedido.headers["x-request-id"] == str(aviso.id_evento)
    assert resultado.veredicto is Veredicto.ENTREGADO


def test_la_ubicacion_va_sin_event_id_porque_el_contrato_no_lo_admite() -> None:
    cliente, m4, _ = _armar(httpx2.Response(201))

    resultado = cliente.enviar(aviso_de_ubicacion(_conductor()))

    [pedido] = m4.pedidos_m4
    assert str(pedido.url) == f"{BASE}/api/v1/conductores/{uid(1)}/ubicacion"
    assert json.loads(pedido.content) == {
        "latitud": -27.4511,
        "longitud": -58.9867,
        "timestamp_ubicacion": "2026-12-01T15:04:05.123456Z",
    }
    assert resultado.veredicto is Veredicto.ENTREGADO


def test_el_pedido_de_token_usa_client_credentials() -> None:
    cliente, m4, _ = _armar()

    cliente.enviar(aviso_de_estado_operativo(_conductor(), AHORA))

    [pedido] = m4.pedidos_token
    assert pedido.method == "POST"
    assert dict(httpx2.QueryParams(pedido.content.decode())) == {
        "grant_type": "client_credentials",
        "client_id": "grupo-15",
        "client_secret": "secreto",
    }


def test_el_token_se_reutiliza_hasta_que_esta_por_vencer() -> None:
    cliente, m4, reloj = _armar()
    aviso = aviso_de_estado_operativo(_conductor(), AHORA)

    cliente.enviar(aviso)
    reloj["ahora"] = AHORA + timedelta(seconds=200)
    cliente.enviar(aviso)
    assert m4.tokens_emitidos == 1

    reloj["ahora"] = AHORA + timedelta(seconds=280)
    cliente.enviar(aviso)
    assert m4.tokens_emitidos == 2


def test_un_401_renueva_el_token_y_reintenta_una_vez_en_el_acto() -> None:
    cliente, m4, _ = _armar(httpx2.Response(401), httpx2.Response(200))

    resultado = cliente.enviar(aviso_de_estado_operativo(_conductor(), AHORA))

    assert resultado.veredicto is Veredicto.ENTREGADO
    assert [p.headers["authorization"] for p in m4.pedidos_m4] == [
        "Bearer token-1",
        "Bearer token-2",
    ]


def test_un_401_repetido_queda_para_reintentar_mas_tarde() -> None:
    cliente, m4, _ = _armar(httpx2.Response(401), httpx2.Response(401))

    resultado = cliente.enviar(aviso_de_estado_operativo(_conductor(), AHORA))

    assert resultado.veredicto is Veredicto.REINTENTAR
    assert len(m4.pedidos_m4) == 2


@pytest.mark.parametrize("estado", [200, 201])
def test_200_y_201_son_entregados(estado: int) -> None:
    cliente, _, _ = _armar(httpx2.Response(estado))

    assert cliente.enviar(aviso_de_estado_operativo(_conductor(), AHORA)).veredicto is (
        Veredicto.ENTREGADO
    )


@pytest.mark.parametrize("aviso", [aviso_de_estado_operativo, None])
def test_un_409_se_descarta_porque_m4_ya_tiene_algo_igual_o_mas_nuevo(aviso) -> None:
    cliente, _, _ = _armar(_problema(409, "CONFLICTO_TIMESTAMP"))
    a_enviar = (
        aviso_de_estado_operativo(_conductor(), AHORA)
        if aviso
        else aviso_de_ubicacion(_conductor())
    )

    resultado = cliente.enviar(a_enviar)

    assert resultado.veredicto is Veredicto.DESCARTADO
    assert resultado.detalle == "409 CONFLICTO_TIMESTAMP"


@pytest.mark.parametrize("estado", [400, 403, 422])
def test_los_errores_del_pedido_se_rechazan_sin_reintentar(estado: int) -> None:
    cliente, _, _ = _armar(_problema(estado, "X"))

    resultado = cliente.enviar(aviso_de_estado_operativo(_conductor(), AHORA))

    assert resultado.veredicto is Veredicto.RECHAZADO
    assert resultado.detalle == f"{estado} X"


def test_un_404_en_el_estado_operativo_se_rechaza() -> None:
    cliente, _, _ = _armar(httpx2.Response(404))

    assert cliente.enviar(aviso_de_estado_operativo(_conductor(), AHORA)).veredicto is (
        Veredicto.RECHAZADO
    )


def test_un_404_en_la_ubicacion_se_reintenta_porque_puede_faltar_el_estado_previo() -> None:
    cliente, _, _ = _armar(httpx2.Response(404))

    resultado = cliente.enviar(aviso_de_ubicacion(_conductor()))

    assert resultado.veredicto is Veredicto.REINTENTAR
    assert resultado.detalle == "404"


def test_un_404_en_la_ubicacion_avisa_que_m4_no_tiene_el_estado_del_conductor() -> None:
    cliente, _, _ = _armar(httpx2.Response(404))

    assert cliente.enviar(aviso_de_ubicacion(_conductor())).m4_sin_estado is True


def test_otro_reintento_no_dice_que_a_m4_le_falte_el_estado() -> None:
    cliente, _, _ = _armar(httpx2.Response(503))

    assert cliente.enviar(aviso_de_ubicacion(_conductor())).m4_sin_estado is False


@pytest.mark.parametrize("estado", [408, 429, 500, 502, 503])
def test_limite_de_solicitudes_y_errores_del_servidor_se_reintentan(estado: int) -> None:
    cliente, _, _ = _armar(httpx2.Response(estado))

    resultado = cliente.enviar(aviso_de_estado_operativo(_conductor(), AHORA))

    assert resultado.veredicto is Veredicto.REINTENTAR
    assert resultado.detalle == str(estado)


@pytest.mark.parametrize(
    "error",
    [httpx2.ConnectError("rechazada"), httpx2.ReadTimeout("lento")],
    ids=["conexion", "timeout"],
)
def test_los_errores_de_red_se_reintentan(error: Exception) -> None:
    cliente, _, _ = _armar(error)

    resultado = cliente.enviar(aviso_de_estado_operativo(_conductor(), AHORA))

    assert resultado.veredicto is Veredicto.REINTENTAR
    assert resultado.detalle == type(error).__name__


def test_si_m1_no_entrega_token_se_reintenta_sin_llamar_a_m4() -> None:
    def m1_caido(pedido: httpx2.Request) -> httpx2.Response:
        return httpx2.Response(503)

    http = httpx2.Client(transport=httpx2.MockTransport(m1_caido))
    cliente = ClienteM4Http(
        BASE, ProveedorDeTokenM1(URL_TOKEN, "grupo-15", "secreto", http=http), http=http
    )

    resultado = cliente.enviar(aviso_de_estado_operativo(_conductor(), AHORA))

    assert resultado.veredicto is Veredicto.REINTENTAR
    assert "token" in resultado.detalle.lower()


def test_la_respuesta_no_filtra_el_secreto_en_el_detalle() -> None:
    cliente, _, _ = _armar(httpx2.Response(500, text="secreto"))

    assert "secreto" not in cliente.enviar(aviso_de_estado_operativo(_conductor(), AHORA)).detalle


def test_el_tipo_del_aviso_decide_la_ruta() -> None:
    assert {t.value for t in TipoAviso} == {"ESTADO_OPERATIVO", "UBICACION"}
