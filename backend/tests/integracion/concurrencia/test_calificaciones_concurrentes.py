"""T910: dos calificaciones simultáneas del mismo viaje no duplican la fila ni los totales."""

from __future__ import annotations

from collections import Counter
from collections.abc import Callable
from uuid import UUID, uuid4

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text
from sqlalchemy.orm import Session

pytestmark = pytest.mark.integration

CALIFICACIONES = "/api/v1/conductores/{id_conductor}/calificaciones"
REPETICIONES = 5


def _crear_conductor(cliente: TestClient, headers: dict[str, str], dni: str = "30123456") -> UUID:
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


def _totales(sesion: Session, id_conductor: UUID) -> tuple[int, int]:
    sesion.rollback()
    suma, cantidad = sesion.execute(
        text(
            "SELECT suma_puntajes, cantidad_calificaciones FROM conductor WHERE id_conductor = :id"
        ),
        {"id": id_conductor},
    ).one()
    return suma, cantidad


def _contar_calificaciones(sesion: Session) -> int:
    sesion.rollback()
    return sesion.execute(text("SELECT count(*) FROM calificacion")).scalar_one()


@pytest.mark.parametrize("repeticion", range(REPETICIONES))
def test_dos_calificaciones_simultaneas_con_el_mismo_puntaje_responden_201_y_suman_una_vez(
    clientes_independientes: tuple[TestClient, TestClient],
    headers_conductor: dict[str, str],
    headers_servicio: dict[str, str],
    peticiones_simultaneas_distintas: Callable[..., list],
    sesion_bd: Session,
    repeticion: int,
) -> None:
    primero, segundo = clientes_independientes
    conductor = _crear_conductor(primero, headers_conductor)
    cuerpo = {"id_viaje": str(uuid4()), "puntaje": 4}
    url = CALIFICACIONES.format(id_conductor=conductor)

    respuestas = peticiones_simultaneas_distintas(
        [
            lambda: primero.post(url, json=cuerpo, headers=headers_servicio),
            lambda: segundo.post(url, json=cuerpo, headers=headers_servicio),
        ]
    )

    assert Counter(respuesta.status_code for respuesta in respuestas) == Counter({201: 2})
    assert len({respuesta.json()["id"] for respuesta in respuestas}) == 1
    assert _contar_calificaciones(sesion_bd) == 1
    assert _totales(sesion_bd, conductor) == (4, 1)


@pytest.mark.parametrize("repeticion", range(REPETICIONES))
def test_dos_calificaciones_simultaneas_con_puntajes_distintos_dan_201_y_409(
    clientes_independientes: tuple[TestClient, TestClient],
    headers_conductor: dict[str, str],
    headers_servicio: dict[str, str],
    peticiones_simultaneas_distintas: Callable[..., list],
    sesion_bd: Session,
    repeticion: int,
) -> None:
    primero, segundo = clientes_independientes
    conductor = _crear_conductor(primero, headers_conductor)
    id_viaje = uuid4()
    url = CALIFICACIONES.format(id_conductor=conductor)

    respuestas = peticiones_simultaneas_distintas(
        [
            lambda: primero.post(
                url, json={"id_viaje": str(id_viaje), "puntaje": 5}, headers=headers_servicio
            ),
            lambda: segundo.post(
                url, json={"id_viaje": str(id_viaje), "puntaje": 2}, headers=headers_servicio
            ),
        ]
    )

    assert Counter(respuesta.status_code for respuesta in respuestas) == Counter({201: 1, 409: 1})
    ganadora = next(respuesta for respuesta in respuestas if respuesta.status_code == 201)
    perdedora = next(respuesta for respuesta in respuestas if respuesta.status_code == 409)
    assert perdedora.json()["codigo"] == "CALIFICACION_DUPLICADA"
    assert _contar_calificaciones(sesion_bd) == 1
    assert _totales(sesion_bd, conductor) == (ganadora.json()["puntaje"], 1)
