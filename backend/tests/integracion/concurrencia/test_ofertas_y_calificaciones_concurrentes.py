"""T827, T839 y T850: lotes y calificaciones simultáneos contra PostgreSQL."""

from __future__ import annotations

from collections import Counter
from collections.abc import Callable
from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, datetime, timedelta
from threading import Barrier
from uuid import UUID, uuid4

import httpx
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text
from sqlalchemy.orm import Session

pytestmark = pytest.mark.integration

CANTIDAD = 20
LOTES = "/api/v1/solicitudes/ofertas/lotes"


def _crear_conductor(cliente: TestClient, headers: dict[str, str], dni: str = "30123456") -> UUID:
    datos = {
        "dni": dni,
        "nombre": "Ana",
        "apellido": "Gomez",
        "telefono": "+5491176543210",
        "email": f"ana{dni}@example.com",
    }
    respuesta = cliente.post("/api/v1/conductores", json=datos, headers=headers)
    assert respuesta.status_code == 201, respuesta.text
    return UUID(respuesta.json()["id"])


def _lote(conductores: list[UUID]) -> dict:
    vence_en = datetime.now(UTC) + timedelta(hours=1)
    return {
        "solicitud_id": str(uuid4()),
        "origen_latitud": -34.6037,
        "origen_longitud": -58.3816,
        "destino_latitud": -34.6038,
        "destino_longitud": -58.3817,
        "tipo_vehiculo": "AUTO",
        "ofertas": [{"oferta_id": str(uuid4()), "conductor_id": str(c)} for c in conductores],
        "vence_en": vence_en.isoformat().replace("+00:00", "Z"),
    }


def _contar(sesion_bd: Session, tabla: str) -> int:
    sesion_bd.rollback()
    return sesion_bd.execute(text(f"SELECT count(*) FROM {tabla}")).scalar_one()


def test_un_lote_con_un_conductor_inexistente_responde_404_y_no_guarda_nada(
    cliente: TestClient,
    headers_conductor: dict[str, str],
    headers_servicio: dict[str, str],
    sesion_bd: Session,
) -> None:
    existente = _crear_conductor(cliente, headers_conductor)

    respuesta = cliente.post(LOTES, json=_lote([existente, uuid4()]), headers=headers_servicio)

    assert respuesta.status_code == 404
    assert _contar(sesion_bd, "solicitud") == 0


def test_veinte_lotes_identicos_simultaneos_dan_200_y_guardan_las_ofertas_una_vez(
    cliente: TestClient,
    headers_conductor: dict[str, str],
    headers_servicio: dict[str, str],
    peticiones_simultaneas: Callable[..., list[httpx.Response]],
    sesion_bd: Session,
) -> None:
    conductores = [
        _crear_conductor(cliente, headers_conductor, "30123456"),
        _crear_conductor(cliente, headers_conductor, "30123457"),
    ]
    lote = _lote(conductores)

    respuestas = peticiones_simultaneas(
        lambda: cliente.post(LOTES, json=lote, headers=headers_servicio)
    )

    assert Counter(r.status_code for r in respuestas) == Counter({200: CANTIDAD})
    assert {r.json()["ofertas_recibidas"] for r in respuestas} == {2}
    assert _contar(sesion_bd, "solicitud") == 2


def test_veinte_calificaciones_simultaneas_suman_los_veinte_puntajes(
    cliente: TestClient,
    headers_conductor: dict[str, str],
    headers_servicio: dict[str, str],
    sesion_bd: Session,
) -> None:
    conductor = _crear_conductor(cliente, headers_conductor)
    viajes = [str(uuid4()) for _ in range(CANTIDAD)]
    puntajes = [(i % 5) + 1 for i in range(CANTIDAD)]
    barrera = Barrier(CANTIDAD)

    def _calificar(viaje: str, puntaje: int) -> httpx.Response:
        barrera.wait(timeout=10)
        return cliente.post(
            f"/api/v1/conductores/{conductor}/calificaciones",
            json={"id_viaje": viaje, "puntaje": puntaje},
            headers=headers_servicio,
        )

    with ThreadPoolExecutor(max_workers=CANTIDAD) as ejecutor:
        futuros = [ejecutor.submit(_calificar, v, p) for v, p in zip(viajes, puntajes, strict=True)]
        respuestas = [f.result(timeout=30) for f in futuros]

    assert Counter(r.status_code for r in respuestas) == Counter({201: CANTIDAD})
    sesion_bd.rollback()
    suma, cantidad = sesion_bd.execute(
        text(
            "SELECT suma_puntajes, cantidad_calificaciones FROM conductor WHERE id_conductor = :id"
        ),
        {"id": conductor},
    ).one()
    assert (suma, cantidad) == (sum(puntajes), CANTIDAD)
    assert _contar(sesion_bd, "calificacion") == CANTIDAD


def test_veinte_reenvios_simultaneos_de_la_misma_calificacion_cuentan_una_vez(
    cliente: TestClient,
    headers_conductor: dict[str, str],
    headers_servicio: dict[str, str],
    peticiones_simultaneas: Callable[..., list[httpx.Response]],
    sesion_bd: Session,
) -> None:
    conductor = _crear_conductor(cliente, headers_conductor)
    cuerpo = {"id_viaje": str(uuid4()), "puntaje": 4}

    respuestas = peticiones_simultaneas(
        lambda: cliente.post(
            f"/api/v1/conductores/{conductor}/calificaciones",
            json=cuerpo,
            headers=headers_servicio,
        )
    )

    assert Counter(r.status_code for r in respuestas) == Counter({201: CANTIDAD})
    assert len({r.json()["id"] for r in respuestas}) == 1
    sesion_bd.rollback()
    suma, cantidad = sesion_bd.execute(
        text(
            "SELECT suma_puntajes, cantidad_calificaciones FROM conductor WHERE id_conductor = :id"
        ),
        {"id": conductor},
    ).one()
    assert (suma, cantidad) == (4, 1)


def test_veinte_reenvios_simultaneos_de_la_calificacion_del_cliente_guardan_una(
    cliente: TestClient,
    headers_conductor: dict[str, str],
    peticiones_simultaneas: Callable[..., list[httpx.Response]],
    sesion_bd: Session,
) -> None:
    conductor = _crear_conductor(cliente, headers_conductor)
    cuerpo = {
        "id_viaje": str(uuid4()),
        "id_cliente": str(uuid4()),
        "puntaje_cli": 5,
        "comentario_cli": "Buen cliente",
    }

    respuestas = peticiones_simultaneas(
        lambda: cliente.post(
            f"/api/v1/conductores/{conductor}/calificaciones-cliente",
            json=cuerpo,
            headers=headers_conductor,
        )
    )

    assert Counter(r.status_code for r in respuestas) == Counter({201: CANTIDAD})
    assert len({r.json()["id"] for r in respuestas}) == 1
    assert _contar(sesion_bd, "calificacion_cliente") == 1
