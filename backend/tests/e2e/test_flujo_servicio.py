"""T912: camino feliz del rol ``servicio`` contra API y Keycloak reales.

Requiere el stack de Docker Compose levantado y el seed cargado. Los tokens se
obtienen con password grant del realm ``m3``; no se firman tokens de prueba.
El conductor ``a1f3c5d7-…-0001`` es el del usuario ``conductor.m3`` del seed;
los UUID de la oferta y del viaje son nuevos en cada ejecución para que el
reenvío idéntico sea la única fuente de idempotencia.
"""

from __future__ import annotations

from datetime import UTC, datetime, timedelta
from typing import Any
from uuid import UUID, uuid4

import httpx
import pytest

pytestmark = pytest.mark.e2e

BASE = "/api/v1/conductores"
OFERTAS = "/api/v1/solicitudes/ofertas/lotes"
ID_CONDUCTOR_SEED = "a1f3c5d7-2b4e-4f60-8a91-3c5e7d9f0001"
ESTADOS_VALIDOS = {"DESCONECTADO", "CONECTADO", "DISPONIBLE", "OCUPADO"}
PUNTAJE = 5


def _lote() -> dict[str, Any]:
    """Un lote de una sola oferta, vigente durante cinco minutos."""
    vence_en = (datetime.now(UTC) + timedelta(minutes=5)).isoformat(timespec="seconds")
    return {
        "solicitud_id": str(uuid4()),
        "origen_latitud": -31.6107,
        "origen_longitud": -60.6973,
        "destino_latitud": -31.7333,
        "destino_longitud": -60.5297,
        "tipo_vehiculo": "AUTO",
        "ofertas": [{"oferta_id": str(uuid4()), "conductor_id": ID_CONDUCTOR_SEED}],
        "vence_en": vence_en.replace("+00:00", "Z"),
    }


def _ofertas_recibidas(
    cliente: httpx.Client,
    headers: dict[str, str],
    oferta_id: str,
) -> list[dict[str, Any]]:
    """El rol servicio no puede listar solicitudes: verifica el operador."""
    respuesta = cliente.get(f"{BASE}/{ID_CONDUCTOR_SEED}/solicitudes", headers=headers)
    assert respuesta.status_code == 200, respuesta.text
    return [oferta for oferta in respuesta.json() if oferta["oferta_id"] == oferta_id]


def _cantidad_calificaciones(cliente: httpx.Client, headers: dict[str, str]) -> int:
    respuesta = cliente.get(f"{BASE}/{ID_CONDUCTOR_SEED}", headers=headers)
    assert respuesta.status_code == 200, respuesta.text
    return respuesta.json()["cantidad_calificaciones"]


def test_flujo_servicio_registra_lote_y_calificacion_sin_duplicar(
    cliente_api: httpx.Client,
    headers_servicio: dict[str, str],
    headers_operador: dict[str, str],
) -> None:
    lote = _lote()
    oferta_id = lote["ofertas"][0]["oferta_id"]
    calificacion = {"id_viaje": str(uuid4()), "puntaje": PUNTAJE}

    assert _ofertas_recibidas(cliente_api, headers_operador, oferta_id) == []

    primera = cliente_api.post(OFERTAS, json=lote, headers=headers_servicio)
    assert primera.status_code == 200, primera.text
    assert primera.json() == {
        "solicitud_id": lote["solicitud_id"],
        "ofertas_recibidas": 1,
    }

    ofertas = _ofertas_recibidas(cliente_api, headers_operador, oferta_id)
    assert len(ofertas) == 1
    assert ofertas[0]["solicitud_id"] == lote["solicitud_id"]
    assert ofertas[0]["id_conductor"] == ID_CONDUCTOR_SEED
    assert ofertas[0]["estado"] == "PENDIENTE"

    estado = cliente_api.get(f"{BASE}/{ID_CONDUCTOR_SEED}/estado", headers=headers_servicio)
    assert estado.status_code == 200, estado.text
    assert estado.json()["id_conductor"] == ID_CONDUCTOR_SEED
    assert estado.json()["estado"] in ESTADOS_VALIDOS

    ubicacion = cliente_api.get(f"{BASE}/{ID_CONDUCTOR_SEED}/ubicacion", headers=headers_servicio)
    assert ubicacion.status_code == 200, ubicacion.text
    assert ubicacion.json()["id_conductor"] == ID_CONDUCTOR_SEED
    assert ubicacion.json()["latitud"] is None or isinstance(ubicacion.json()["latitud"], float)
    assert ubicacion.json()["longitud"] is None or isinstance(ubicacion.json()["longitud"], float)

    cantidad_antes = _cantidad_calificaciones(cliente_api, headers_servicio)
    url_calificacion = f"{BASE}/{ID_CONDUCTOR_SEED}/calificaciones"

    primera_calificacion = cliente_api.post(
        url_calificacion, json=calificacion, headers=headers_servicio
    )
    assert primera_calificacion.status_code == 201, primera_calificacion.text
    registrada = primera_calificacion.json()
    assert isinstance(UUID(registrada["id"]), UUID)
    assert registrada["id_conductor"] == ID_CONDUCTOR_SEED
    assert registrada["id_viaje"] == calificacion["id_viaje"]
    assert registrada["puntaje"] == PUNTAJE
    assert registrada["fecha"]
    assert _cantidad_calificaciones(cliente_api, headers_servicio) == cantidad_antes + 1

    reenvio_calificacion = cliente_api.post(
        url_calificacion, json=calificacion, headers=headers_servicio
    )
    assert reenvio_calificacion.status_code == 201, reenvio_calificacion.text
    assert reenvio_calificacion.json() == registrada
    assert _cantidad_calificaciones(cliente_api, headers_servicio) == cantidad_antes + 1

    reenvio_lote = cliente_api.post(OFERTAS, json=lote, headers=headers_servicio)
    assert reenvio_lote.status_code == 200, reenvio_lote.text
    assert reenvio_lote.json() == primera.json()

    assert len(_ofertas_recibidas(cliente_api, headers_operador, oferta_id)) == 1
    assert _cantidad_calificaciones(cliente_api, headers_servicio) == cantidad_antes + 1
