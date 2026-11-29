"""Flujo HTTP de solicitudes respaldado por PostgreSQL y el seed de M3."""

from __future__ import annotations

import importlib.util
from pathlib import Path
from types import ModuleType

import pytest
from app.api import dependencias
from app.api.main import crear_app
from app.api.seguridad import obtener_cliente_jwks
from app.infraestructura.db.modelos import Conductor
from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.orm import Session, sessionmaker

from tests.api.conftest import instalar_limitador_falso

URL_CONDUCTOR = "/api/v1/conductores/{id_conductor}"
URL_ESTADO = "/api/v1/conductores/{id_conductor}/estado"
URL_UBICACION = "/api/v1/conductores/{id_conductor}/ubicacion"
URL_SOLICITUDES = "/api/v1/conductores/{id_conductor}/solicitudes"

RUTA_SEED = Path(__file__).resolve().parents[4] / "infra" / "seed" / "cargar_datos.py"
ESPECIFICACION_SEED = importlib.util.spec_from_file_location("seed_m3_solicitudes", RUTA_SEED)
if ESPECIFICACION_SEED is None or ESPECIFICACION_SEED.loader is None:
    raise RuntimeError(f"No se pudo cargar el seed de M3 desde {RUTA_SEED}")
MODULO_SEED = importlib.util.module_from_spec(ESPECIFICACION_SEED)
ESPECIFICACION_SEED.loader.exec_module(MODULO_SEED)
if not isinstance(MODULO_SEED, ModuleType):
    raise RuntimeError("El modulo del seed de M3 no se cargo correctamente")


@pytest.fixture
def cliente_solicitudes_pg(
    monkeypatch: pytest.MonkeyPatch,
    fabrica_sesiones: sessionmaker[Session],
    cliente_jwks,
    entorno: None,
) -> TestClient:
    monkeypatch.setenv("KEYCLOAK_PUBLIC_URL", "http://localhost:8080")
    monkeypatch.setattr(dependencias, "_fabrica_de_sesiones", lambda: fabrica_sesiones)
    app = crear_app()
    app.dependency_overrides[obtener_cliente_jwks] = lambda: cliente_jwks
    instalar_limitador_falso(app)
    with TestClient(app) as cliente:
        yield cliente
    app.dependency_overrides.clear()


@pytest.fixture
def seed_solicitudes_pg(url_integracion: str) -> None:
    MODULO_SEED.cargar_datos(url_integracion)


def _conductor(sesion_bd: Session, dni: str) -> Conductor:
    conductor = sesion_bd.scalar(select(Conductor).where(Conductor.dni == dni))
    assert conductor is not None
    return conductor


def test_endpoints_no_alteran_calificaciones_del_seed(
    cliente_solicitudes_pg: TestClient,
    sesion_bd: Session,
    seed_solicitudes_pg: None,
    headers_conductor_de,
    headers_servicio,
) -> None:
    conductor_sin_calificaciones = _conductor(sesion_bd, "28444555")
    conductor_calificado = _conductor(sesion_bd, "30111222")
    assert (
        conductor_sin_calificaciones.suma_puntajes,
        conductor_sin_calificaciones.cantidad_calificaciones,
    ) == (0, 0)
    assert (
        conductor_calificado.suma_puntajes,
        conductor_calificado.cantidad_calificaciones,
    ) == (20, 4)
    id_sin_calificaciones = conductor_sin_calificaciones.id_conductor
    id_calificado = conductor_calificado.id_conductor

    respuestas_get = (
        cliente_solicitudes_pg.get(
            URL_CONDUCTOR.format(id_conductor=id_sin_calificaciones),
            headers=headers_servicio,
        ),
        cliente_solicitudes_pg.get("/api/v1/conductores", headers=headers_servicio),
        cliente_solicitudes_pg.get(
            URL_ESTADO.format(id_conductor=id_sin_calificaciones),
            headers=headers_servicio,
        ),
        cliente_solicitudes_pg.get(
            URL_UBICACION.format(id_conductor=id_sin_calificaciones),
            headers=headers_servicio,
        ),
        cliente_solicitudes_pg.get(
            URL_SOLICITUDES.format(id_conductor=id_sin_calificaciones),
            headers=headers_conductor_de(id_sin_calificaciones),
        ),
        cliente_solicitudes_pg.get(
            URL_CONDUCTOR.format(id_conductor=id_calificado),
            headers=headers_servicio,
        ),
    )
    assert all(respuesta.status_code == 200 for respuesta in respuestas_get)
    detalle_sin_calificaciones = respuestas_get[0].json()
    detalle_calificado = respuestas_get[5].json()
    assert detalle_sin_calificaciones["puntaje_promedio"] is None
    assert detalle_sin_calificaciones["cantidad_calificaciones"] == 0
    assert detalle_calificado["puntaje_promedio"] == 5.0
    assert detalle_calificado["cantidad_calificaciones"] == 4
    listado = respuestas_get[1].json()
    sin_calificaciones_en_lista = next(
        item for item in listado if item["id"] == str(id_sin_calificaciones)
    )
    assert sin_calificaciones_en_lista["puntaje_promedio"] is None
    assert sin_calificaciones_en_lista["cantidad_calificaciones"] == 0

    sesion_bd.expire_all()
    assert (
        conductor_sin_calificaciones.suma_puntajes,
        conductor_sin_calificaciones.cantidad_calificaciones,
    ) == (0, 0)
    assert (
        conductor_calificado.suma_puntajes,
        conductor_calificado.cantidad_calificaciones,
    ) == (20, 4)
