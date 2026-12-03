"""T909: dos lotes de ofertas simultáneos no duplican filas ni aceptan datos distintos."""

from __future__ import annotations

from collections import Counter
from collections.abc import Callable
from datetime import UTC, datetime, timedelta
from uuid import UUID, uuid4

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text
from sqlalchemy.orm import Session

pytestmark = pytest.mark.integration

LOTES = "/api/v1/solicitudes/ofertas/lotes"
REPETICIONES = 5
LATITUD = -34.6037
LONGITUD = -58.3816
LATITUD_DESTINO = -34.6038
LONGITUD_DESTINO = -58.3817


def _crear_conductor(cliente: TestClient, headers: dict[str, str], dni: str) -> UUID:
    respuesta = cliente.post(
        "/api/v1/conductores",
        json={
            "dni": dni,
            "nombre": "Ana",
            "apellido": "Gómez",
            "telefono": "+5491176543210",
            "email": f"ana{dni}@example.com",
        },
        headers=headers,
    )
    assert respuesta.status_code == 201, respuesta.text
    return UUID(respuesta.json()["id"])


def _lote(
    conductores: list[UUID],
    ofertas: list[UUID],
    *,
    solicitud_id: UUID | None = None,
    destino_latitud: float = LATITUD_DESTINO,
    destino_longitud: float = LONGITUD_DESTINO,
) -> dict[str, object]:
    return {
        "solicitud_id": str(solicitud_id or uuid4()),
        "origen_latitud": LATITUD,
        "origen_longitud": LONGITUD,
        "destino_latitud": destino_latitud,
        "destino_longitud": destino_longitud,
        "tipo_vehiculo": "AUTO",
        "ofertas": [
            {"oferta_id": str(oferta_id), "conductor_id": str(id_conductor)}
            for oferta_id, id_conductor in zip(ofertas, conductores, strict=True)
        ],
        "vence_en": (datetime.now(UTC) + timedelta(hours=1)).isoformat(),
    }


def _contar_oferta(sesion: Session, oferta_id: UUID) -> int:
    sesion.rollback()
    return sesion.execute(
        text("SELECT count(*) FROM solicitud WHERE oferta_id = :id"),
        {"id": oferta_id},
    ).scalar_one()


def _fila_de_oferta(sesion: Session, oferta_id: UUID):
    sesion.rollback()
    return sesion.execute(
        text("SELECT solicitud_id, destino_latitud FROM solicitud WHERE oferta_id = :id"),
        {"id": oferta_id},
    ).one()


@pytest.mark.parametrize("repeticion", range(REPETICIONES))
def test_dos_lotes_identicos_simultaneos_guardan_una_fila_por_oferta(
    clientes_independientes: tuple[TestClient, TestClient],
    headers_conductor: dict[str, str],
    headers_servicio: dict[str, str],
    peticiones_simultaneas_distintas: Callable[..., list],
    sesion_bd: Session,
    repeticion: int,
) -> None:
    primero, segundo = clientes_independientes
    conductores = [
        _crear_conductor(primero, headers_conductor, "30123456"),
        _crear_conductor(primero, headers_conductor, "30123457"),
    ]
    ofertas = [uuid4(), uuid4()]
    cuerpo = _lote(conductores, ofertas)

    respuestas = peticiones_simultaneas_distintas(
        [
            lambda: primero.post(LOTES, json=cuerpo, headers=headers_servicio),
            lambda: segundo.post(LOTES, json=cuerpo, headers=headers_servicio),
        ]
    )

    assert Counter(respuesta.status_code for respuesta in respuestas) == Counter({200: 2})
    assert {respuesta.json()["ofertas_recibidas"] for respuesta in respuestas} == {2}
    assert [_contar_oferta(sesion_bd, oferta_id) for oferta_id in ofertas] == [1, 1]


@pytest.mark.parametrize("repeticion", range(REPETICIONES))
def test_dos_lotes_con_el_mismo_oferta_id_y_datos_distintos_dan_200_y_409(
    clientes_independientes: tuple[TestClient, TestClient],
    headers_conductor: dict[str, str],
    headers_servicio: dict[str, str],
    peticiones_simultaneas_distintas: Callable[..., list],
    sesion_bd: Session,
    repeticion: int,
) -> None:
    primero, segundo = clientes_independientes
    conductor = _crear_conductor(primero, headers_conductor, "30123456")
    oferta = uuid4()
    solicitud_a = uuid4()
    solicitud_b = uuid4()
    destino_a = LATITUD_DESTINO
    destino_b = LATITUD_DESTINO - 0.5
    lote_a = _lote([conductor], [oferta], solicitud_id=solicitud_a, destino_latitud=destino_a)
    lote_b = _lote([conductor], [oferta], solicitud_id=solicitud_b, destino_latitud=destino_b)

    respuestas = peticiones_simultaneas_distintas(
        [
            lambda: primero.post(LOTES, json=lote_a, headers=headers_servicio),
            lambda: segundo.post(LOTES, json=lote_b, headers=headers_servicio),
        ]
    )

    assert Counter(respuesta.status_code for respuesta in respuestas) == Counter({200: 1, 409: 1})
    ganadora = next(respuesta for respuesta in respuestas if respuesta.status_code == 200)
    perdedora = next(respuesta for respuesta in respuestas if respuesta.status_code == 409)
    assert perdedora.json()["codigo"] == "SOLICITUD_DUPLICADA"
    assert _contar_oferta(sesion_bd, oferta) == 1

    fila = _fila_de_oferta(sesion_bd, oferta)
    solicitud_ganadora = UUID(ganadora.json()["solicitud_id"])
    destino_ganador = destino_a if solicitud_ganadora == solicitud_a else destino_b
    assert fila.solicitud_id == solicitud_ganadora
    assert fila.destino_latitud == pytest.approx(destino_ganador)
