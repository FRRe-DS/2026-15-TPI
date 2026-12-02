"""T911: PATCH de estado y calificaciones simultáneos no pierden cambios confirmados."""

from __future__ import annotations

from collections import Counter
from collections.abc import Callable
from uuid import UUID, uuid4

import pytest
from app.infraestructura.db.modelos import Conductor as ConductorOrm
from app.infraestructura.db.modelos import Vehiculo as VehiculoOrm
from fastapi.testclient import TestClient
from sqlalchemy import text
from sqlalchemy.orm import Session, sessionmaker

pytestmark = pytest.mark.integration

ESTADO = "/api/v1/conductores/{id_conductor}/estado"
CALIFICACIONES = "/api/v1/conductores/{id_conductor}/calificaciones"
REPETICIONES = 5
ESTADOS_VALIDOS = {"DESCONECTADO", "CONECTADO", "DISPONIBLE", "OCUPADO"}


def _crear_conductor_disponible(
    fabrica_sesiones: sessionmaker[Session],
    *,
    dni: str = "30123456",
    patente: str = "TEST900",
) -> tuple[UUID, UUID]:
    """Conductor aprobado, DISPONIBLE y con un vehículo activo aprobado."""
    with fabrica_sesiones() as sesion:
        conductor = ConductorOrm(
            dni=dni,
            nombre="Ana",
            apellido="Gómez",
            telefono="+5491176543210",
            email=f"ana{dni}@example.com",
            estado_habilitacion="APROBADA",
            estado="DISPONIBLE",
        )
        sesion.add(conductor)
        sesion.flush()
        vehiculo = VehiculoOrm(
            id_conductor=conductor.id_conductor,
            patente=patente,
            marca="Toyota",
            modelo="Corolla",
            anio=2022,
            tipo="AUTO",
            estado_habilitacion="APROBADA",
        )
        sesion.add(vehiculo)
        sesion.flush()
        id_conductor = conductor.id_conductor
        id_vehiculo = vehiculo.id_vehiculo
        conductor.id_vehiculo_activo = id_vehiculo
        sesion.commit()
    return id_conductor, id_vehiculo


def _estado_en_bd(sesion: Session, id_conductor: UUID) -> str:
    sesion.rollback()
    return sesion.execute(
        text("SELECT estado FROM conductor WHERE id_conductor = :id"),
        {"id": id_conductor},
    ).scalar_one()


def _vehiculo_activo_en_bd(sesion: Session, id_conductor: UUID) -> UUID | None:
    sesion.rollback()
    return sesion.execute(
        text("SELECT id_vehiculo_activo FROM conductor WHERE id_conductor = :id"),
        {"id": id_conductor},
    ).scalar_one()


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
def test_dos_patch_de_estado_simultaneos_dejan_un_estado_valido(
    clientes_independientes: tuple[TestClient, TestClient],
    fabrica_sesiones: sessionmaker[Session],
    headers_conductor: dict[str, str],
    peticiones_simultaneas_distintas: Callable[..., list],
    sesion_bd: Session,
    repeticion: int,
) -> None:
    primero, segundo = clientes_independientes
    id_conductor, id_vehiculo = _crear_conductor_disponible(fabrica_sesiones)
    url = ESTADO.format(id_conductor=id_conductor)

    respuestas = peticiones_simultaneas_distintas(
        [
            lambda: primero.patch(url, json={"estado": "OCUPADO"}, headers=headers_conductor),
            lambda: segundo.patch(url, json={"estado": "DISPONIBLE"}, headers=headers_conductor),
        ]
    )

    assert Counter(respuesta.status_code for respuesta in respuestas) == Counter({200: 2})
    estados_confirmados = {respuesta.json()["estado"] for respuesta in respuestas}
    assert estados_confirmados <= {"OCUPADO", "DISPONIBLE"}

    estado_final = _estado_en_bd(sesion_bd, id_conductor)
    assert estado_final in estados_confirmados
    assert estado_final in ESTADOS_VALIDOS
    assert _vehiculo_activo_en_bd(sesion_bd, id_conductor) == id_vehiculo

    lectura = primero.get(url, headers=headers_conductor)
    assert lectura.status_code == 200, lectura.text
    assert lectura.json()["estado"] == estado_final
    assert lectura.json()["id_vehiculo_activo"] == str(id_vehiculo)
    assert lectura.json()["actualizado"] is not None


@pytest.mark.parametrize("repeticion", range(REPETICIONES))
def test_patch_de_estado_y_calificacion_simultaneos_no_pierden_cambios(
    clientes_independientes: tuple[TestClient, TestClient],
    fabrica_sesiones: sessionmaker[Session],
    headers_conductor: dict[str, str],
    headers_servicio: dict[str, str],
    peticiones_simultaneas_distintas: Callable[..., list],
    sesion_bd: Session,
    repeticion: int,
) -> None:
    primero, segundo = clientes_independientes
    id_conductor, _ = _crear_conductor_disponible(fabrica_sesiones)

    respuestas = peticiones_simultaneas_distintas(
        [
            lambda: primero.patch(
                ESTADO.format(id_conductor=id_conductor),
                json={"estado": "OCUPADO"},
                headers=headers_conductor,
            ),
            lambda: segundo.post(
                CALIFICACIONES.format(id_conductor=id_conductor),
                json={"id_viaje": str(uuid4()), "puntaje": 5},
                headers=headers_servicio,
            ),
        ]
    )

    assert respuestas[0].status_code == 200, respuestas[0].text
    assert respuestas[1].status_code == 201, respuestas[1].text
    assert _estado_en_bd(sesion_bd, id_conductor) == "OCUPADO"
    assert _totales(sesion_bd, id_conductor) == (5, 1)
    assert _contar_calificaciones(sesion_bd) == 1

    lectura = primero.get(
        ESTADO.format(id_conductor=id_conductor),
        headers=headers_conductor,
    )
    assert lectura.status_code == 200, lectura.text
    assert lectura.json()["estado"] == "OCUPADO"
