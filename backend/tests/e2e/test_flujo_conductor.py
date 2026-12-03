"""T913: camino feliz del conductor contra API y Keycloak reales.

Requiere el stack de Docker Compose levantado y el seed cargado. El usuario
``conductor.m3`` representa al conductor ``a1f3c5d7-…-0001`` del seed, con
habilitación aprobada y vehículo activo aprobado. El test normaliza el estado
inicial a ``CONECTADO`` para ser repetible y usa un ``id_viaje`` nuevo en cada
ejecución para la calificación al cliente.
"""

from __future__ import annotations

from typing import Any
from uuid import UUID, uuid4

import httpx
import pytest

pytestmark = pytest.mark.e2e

BASE = "/api/v1/conductores"
ID_CONDUCTOR_SEED = "a1f3c5d7-2b4e-4f60-8a91-3c5e7d9f0001"
ESTADO = f"{BASE}/{ID_CONDUCTOR_SEED}/estado"
CALIFICACIONES_CLIENTE = f"{BASE}/{ID_CONDUCTOR_SEED}/calificaciones-cliente"


def _obtener_estado(cliente: httpx.Client, headers: dict[str, str]) -> dict[str, Any]:
    respuesta = cliente.get(ESTADO, headers=headers)
    assert respuesta.status_code == 200, respuesta.text
    return respuesta.json()


def _cambiar_estado(
    cliente: httpx.Client,
    headers: dict[str, str],
    estado: str,
) -> httpx.Response:
    return cliente.patch(ESTADO, json={"estado": estado}, headers=headers)


def test_flujo_conductor_pasa_a_ocupado_y_califica_al_cliente(
    cliente_api: httpx.Client,
    headers_conductor: dict[str, str],
) -> None:
    if _obtener_estado(cliente_api, headers_conductor)["estado"] != "CONECTADO":
        normalizacion = _cambiar_estado(cliente_api, headers_conductor, "CONECTADO")
        assert normalizacion.status_code == 200, normalizacion.text
    assert _obtener_estado(cliente_api, headers_conductor)["estado"] == "CONECTADO"

    disponible = _cambiar_estado(cliente_api, headers_conductor, "DISPONIBLE")
    assert disponible.status_code == 200, disponible.text
    assert disponible.json()["estado"] == "DISPONIBLE"
    assert disponible.json()["id_conductor"] == ID_CONDUCTOR_SEED

    ocupado = _cambiar_estado(cliente_api, headers_conductor, "OCUPADO")
    assert ocupado.status_code == 200, ocupado.text
    assert ocupado.json()["estado"] == "OCUPADO"
    assert _obtener_estado(cliente_api, headers_conductor)["estado"] == "OCUPADO"

    reenvio_ocupado = _cambiar_estado(cliente_api, headers_conductor, "OCUPADO")
    assert reenvio_ocupado.status_code == 200, reenvio_ocupado.text
    assert reenvio_ocupado.json() == ocupado.json()
    assert _obtener_estado(cliente_api, headers_conductor)["estado"] == "OCUPADO"

    conectado = _cambiar_estado(cliente_api, headers_conductor, "CONECTADO")
    assert conectado.status_code == 200, conectado.text
    assert conectado.json()["estado"] == "CONECTADO"

    rechazado = _cambiar_estado(cliente_api, headers_conductor, "OCUPADO")
    assert rechazado.status_code == 409, rechazado.text
    assert rechazado.json()["codigo"] == "TRANSICION_INVALIDA"
    assert _obtener_estado(cliente_api, headers_conductor)["estado"] == "CONECTADO"

    calificacion = {
        "id_viaje": str(uuid4()),
        "id_cliente": str(uuid4()),
        "puntaje_cli": 4,
        "comentario_cli": "Viaje correcto, registrado por el conductor.",
    }
    respuesta = cliente_api.post(
        CALIFICACIONES_CLIENTE, json=calificacion, headers=headers_conductor
    )
    assert respuesta.status_code == 201, respuesta.text
    registrada = respuesta.json()
    assert isinstance(UUID(registrada["id"]), UUID)
    assert registrada["id_conductor"] == ID_CONDUCTOR_SEED
    assert registrada["id_viaje"] == calificacion["id_viaje"]
    assert registrada["puntaje_cli"] == calificacion["puntaje_cli"]
    assert registrada["comentario_cli"] == calificacion["comentario_cli"]

    reenvio = cliente_api.post(CALIFICACIONES_CLIENTE, json=calificacion, headers=headers_conductor)
    assert reenvio.status_code == 201, reenvio.text
    assert reenvio.json() == registrada
