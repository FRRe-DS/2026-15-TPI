"""Calificaciones 3.0.1 validadas contra el contrato con la API y SQL reales."""

from __future__ import annotations

from collections.abc import Callable
from typing import Any
from uuid import UUID, uuid4

import httpx
import pytest
from fastapi.testclient import TestClient

pytestmark = pytest.mark.integration

CALIFICACIONES = "/api/v1/conductores/{id_conductor}/calificaciones"
CALIFICACIONES_CLIENTE = "/api/v1/conductores/{id_conductor}/calificaciones-cliente"


@pytest.fixture
def conductor(crear_conductor: Callable[..., dict[str, Any]]) -> dict[str, Any]:
    return crear_conductor()


def _error(respuesta: httpx.Response, codigo: str) -> None:
    assert respuesta.json()["codigo"] == codigo, respuesta.text


def test_calificar_conductor_cumple_el_contrato_y_es_idempotente(
    cliente: TestClient,
    conductor: dict[str, Any],
    headers_servicio: dict[str, str],
    validar_contrato: Callable[[httpx.Response], None],
) -> None:
    url = CALIFICACIONES.format(id_conductor=conductor["id"])
    cuerpo = {"id_viaje": str(uuid4()), "puntaje": 5}

    primera = cliente.post(url, json=cuerpo, headers=headers_servicio)
    validar_contrato(primera)
    assert primera.status_code == 201, primera.text
    datos = primera.json()
    assert set(datos) == {"id", "id_viaje", "id_conductor", "puntaje", "fecha"}
    assert UUID(datos["id"])
    assert UUID(datos["id_viaje"]) == UUID(cuerpo["id_viaje"])
    assert UUID(datos["id_conductor"]) == UUID(conductor["id"])
    assert datos["puntaje"] == 5

    segunda = cliente.post(url, json=cuerpo, headers=headers_servicio)
    validar_contrato(segunda)

    assert segunda.status_code == 201
    assert segunda.json() == datos


def test_calificar_conductor_rechaza_un_puntaje_fuera_de_rango(
    cliente: TestClient,
    conductor: dict[str, Any],
    headers_servicio: dict[str, str],
    validar_respuesta: Callable[[httpx.Response], None],
) -> None:
    respuesta = cliente.post(
        CALIFICACIONES.format(id_conductor=conductor["id"]),
        json={"id_viaje": str(uuid4()), "puntaje": 0},
        headers=headers_servicio,
    )

    validar_respuesta(respuesta)
    assert respuesta.status_code == 422
    _error(respuesta, "DATOS_INVALIDOS")


def test_calificar_conductor_rechaza_un_viaje_ya_calificado_con_otro_puntaje(
    cliente: TestClient,
    conductor: dict[str, Any],
    headers_servicio: dict[str, str],
    validar_contrato: Callable[[httpx.Response], None],
) -> None:
    url = CALIFICACIONES.format(id_conductor=conductor["id"])
    id_viaje = str(uuid4())
    primera = cliente.post(url, json={"id_viaje": id_viaje, "puntaje": 5}, headers=headers_servicio)
    assert primera.status_code == 201, primera.text

    segunda = cliente.post(url, json={"id_viaje": id_viaje, "puntaje": 3}, headers=headers_servicio)

    validar_contrato(segunda)
    assert segunda.status_code == 409
    _error(segunda, "CALIFICACION_DUPLICADA")


def test_calificar_conductor_inexistente_responde_404(
    cliente: TestClient,
    headers_servicio: dict[str, str],
    validar_contrato: Callable[[httpx.Response], None],
) -> None:
    respuesta = cliente.post(
        CALIFICACIONES.format(id_conductor=uuid4()),
        json={"id_viaje": str(uuid4()), "puntaje": 4},
        headers=headers_servicio,
    )

    validar_contrato(respuesta)
    assert respuesta.status_code == 404
    _error(respuesta, "NO_ENCONTRADO")


def test_calificar_cliente_cumple_el_contrato_y_es_idempotente(
    cliente: TestClient,
    conductor: dict[str, Any],
    headers_conductor_de: Callable[[UUID | str], dict[str, str]],
    validar_contrato: Callable[[httpx.Response], None],
) -> None:
    url = CALIFICACIONES_CLIENTE.format(id_conductor=conductor["id"])
    cuerpo = {
        "id_viaje": str(uuid4()),
        "id_cliente": str(uuid4()),
        "puntaje_cli": 4,
        "comentario_cli": "Puntual y amable.",
    }
    headers = headers_conductor_de(conductor["id"])

    primera = cliente.post(url, json=cuerpo, headers=headers)
    validar_contrato(primera)
    assert primera.status_code == 201, primera.text
    datos = primera.json()
    assert set(datos) == {
        "id",
        "id_viaje",
        "id_conductor",
        "id_cliente",
        "puntaje_cli",
        "comentario_cli",
        "fecha",
    }
    assert UUID(datos["id"])
    assert UUID(datos["id_cliente"]) == UUID(cuerpo["id_cliente"])
    assert datos["puntaje_cli"] == 4
    assert datos["comentario_cli"] == "Puntual y amable."

    segunda = cliente.post(url, json=cuerpo, headers=headers)
    validar_contrato(segunda)

    assert segunda.status_code == 201
    assert segunda.json() == datos


def test_calificar_cliente_rechaza_otro_comentario_para_el_mismo_viaje(
    cliente: TestClient,
    conductor: dict[str, Any],
    headers_conductor_de: Callable[[UUID | str], dict[str, str]],
    validar_contrato: Callable[[httpx.Response], None],
) -> None:
    url = CALIFICACIONES_CLIENTE.format(id_conductor=conductor["id"])
    id_viaje = str(uuid4())
    cuerpo = {
        "id_viaje": id_viaje,
        "id_cliente": str(uuid4()),
        "puntaje_cli": 4,
        "comentario_cli": "Puntual y amable.",
    }
    headers = headers_conductor_de(conductor["id"])
    primera = cliente.post(url, json=cuerpo, headers=headers)
    assert primera.status_code == 201, primera.text

    segunda = cliente.post(
        url, json={**cuerpo, "comentario_cli": "Otro comentario"}, headers=headers
    )

    validar_contrato(segunda)
    assert segunda.status_code == 409
    _error(segunda, "CALIFICACION_DUPLICADA")


def test_calificar_cliente_rechaza_un_comentario_demasiado_largo(
    cliente: TestClient,
    conductor: dict[str, Any],
    headers_conductor_de: Callable[[UUID | str], dict[str, str]],
    validar_respuesta: Callable[[httpx.Response], None],
) -> None:
    respuesta = cliente.post(
        CALIFICACIONES_CLIENTE.format(id_conductor=conductor["id"]),
        json={
            "id_viaje": str(uuid4()),
            "id_cliente": str(uuid4()),
            "puntaje_cli": 4,
            "comentario_cli": "x" * 501,
        },
        headers=headers_conductor_de(conductor["id"]),
    )

    validar_respuesta(respuesta)
    assert respuesta.status_code == 422
    _error(respuesta, "DATOS_INVALIDOS")


def test_el_rol_servicio_no_puede_calificar_al_cliente(
    cliente: TestClient,
    conductor: dict[str, Any],
    headers_servicio: dict[str, str],
    validar_respuesta: Callable[[httpx.Response], None],
) -> None:
    respuesta = cliente.post(
        CALIFICACIONES_CLIENTE.format(id_conductor=conductor["id"]),
        json={
            "id_viaje": str(uuid4()),
            "id_cliente": str(uuid4()),
            "puntaje_cli": 4,
        },
        headers=headers_servicio,
    )

    validar_respuesta(respuesta)
    assert respuesta.status_code == 403
    _error(respuesta, "SIN_PERMISOS")
