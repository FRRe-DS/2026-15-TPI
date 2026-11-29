"""Endpoint de listado de solicitudes del conductor (operación 16)."""

from __future__ import annotations

from datetime import UTC, datetime
from types import SimpleNamespace

import pytest
from app.api import dependencias
from app.api.main import crear_app
from app.api.seguridad import obtener_cliente_jwks
from app.dominio.errores import NoEncontrado
from app.dominio.solicitud import EstadoSolicitud, Solicitud
from fastapi.testclient import TestClient

from tests.api.conftest import CasoDeUsoFalso, devolver_caso, instalar_limitador_falso
from tests.ids import uid

LISTADO = "/api/v1/conductores/{id}/solicitudes"
VENCE = datetime(2026, 10, 3, 18, 45, 30, tzinfo=UTC)
HORA_RTA = "2026-10-03T18:44:10Z"

PROVEEDORES = {
    "listar": "obtener_caso_listar_solicitudes_conductor",
}


def _solicitud(**cambios) -> Solicitud:
    datos = {
        "id": str(uid(340)),
        "id_conductor": str(uid(1)),
        "id_viaje": str(uid(5521)),
        "estado": EstadoSolicitud.PENDIENTE,
        "vence_en": VENCE,
    }
    datos.update(cambios)
    return Solicitud(**datos)


@pytest.fixture
def casos_solicitudes() -> dict[str, CasoDeUsoFalso]:
    return {"listar": CasoDeUsoFalso([_solicitud()])}


@pytest.fixture
def client_solicitudes(
    casos_solicitudes: dict[str, CasoDeUsoFalso],
    cliente_jwks: SimpleNamespace,
    entorno: None,
) -> TestClient:
    app = crear_app()
    app.dependency_overrides[obtener_cliente_jwks] = lambda: cliente_jwks
    instalar_limitador_falso(app)
    for clave, nombre in PROVEEDORES.items():
        app.dependency_overrides[getattr(dependencias, nombre)] = devolver_caso(
            casos_solicitudes[clave]
        )
    with TestClient(app) as test_client:
        yield test_client
    app.dependency_overrides.clear()


# --- GET solicitudes del conductor -------------------------------------------------


def test_listar_devuelve_las_solicitudes_del_conductor(
    client_solicitudes, casos_solicitudes, headers_conductor_de
) -> None:
    respuesta = client_solicitudes.get(
        LISTADO.format(id=uid(1)), headers=headers_conductor_de(uid(1))
    )

    assert respuesta.status_code == 200
    assert respuesta.json() == [
        {
            "id": str(uid(340)),
            "id_conductor": str(uid(1)),
            "id_viaje": str(uid(5521)),
            "estado": "PENDIENTE",
            "vence_en": "2026-10-03T18:45:30Z",
            "respuesta": None,
            "hora_rta": None,
        }
    ]
    assert casos_solicitudes["listar"].llamadas == [{"id_conductor": uid(1), "estado": None}]


def test_listar_serializa_pendientes_vencidas_y_respondidas(
    client_solicitudes, casos_solicitudes, headers_operador
) -> None:
    respondida = _solicitud(
        id=uid(342),
        estado=EstadoSolicitud.RECHAZADO,
        respuesta=EstadoSolicitud.RECHAZADO,
        hora_rta=datetime(2026, 10, 3, 18, 44, 10, tzinfo=UTC),
    )
    casos_solicitudes["listar"].resultado = [
        _solicitud(id=uid(340)),
        _solicitud(id=uid(341), estado=EstadoSolicitud.VENCIDA),
        respondida,
    ]

    respuesta = client_solicitudes.get(LISTADO.format(id=uid(1)), headers=headers_operador)

    assert respuesta.status_code == 200
    por_id = {solicitud["id"]: solicitud for solicitud in respuesta.json()}
    assert por_id[str(uid(340))]["estado"] == "PENDIENTE"
    assert por_id[str(uid(341))]["estado"] == "VENCIDA"
    assert por_id[str(uid(341))]["respuesta"] is None
    assert por_id[str(uid(342))]["estado"] == "RECHAZADO"
    assert por_id[str(uid(342))]["respuesta"] == "RECHAZADO"
    assert por_id[str(uid(342))]["hora_rta"] == HORA_RTA


def test_listar_admite_el_filtro_estado(
    client_solicitudes, casos_solicitudes, headers_operador
) -> None:
    respuesta = client_solicitudes.get(
        LISTADO.format(id=uid(1)), params={"estado": "VENCIDA"}, headers=headers_operador
    )

    assert respuesta.status_code == 200
    assert casos_solicitudes["listar"].llamadas == [
        {"id_conductor": uid(1), "estado": EstadoSolicitud.VENCIDA}
    ]


def test_listar_con_estado_invalido_es_400(
    client_solicitudes, casos_solicitudes, headers_operador
) -> None:
    respuesta = client_solicitudes.get(
        LISTADO.format(id=uid(1)), params={"estado": "CANCELADA"}, headers=headers_operador
    )

    assert respuesta.status_code == 400
    assert respuesta.json()["codigo"] == "SOLICITUD_INVALIDA"
    assert casos_solicitudes["listar"].llamadas == []


def test_el_conductor_lista_solo_las_suyas(
    client_solicitudes, casos_solicitudes, headers_conductor_de
) -> None:
    respuesta = client_solicitudes.get(
        LISTADO.format(id=uid(99)), headers=headers_conductor_de(uid(1))
    )

    assert respuesta.status_code == 403
    assert respuesta.json()["codigo"] == "ACCESO_PROHIBIDO"
    assert casos_solicitudes["listar"].llamadas == []


def test_el_servicio_no_lista_solicitudes(
    client_solicitudes, casos_solicitudes, headers_servicio
) -> None:
    respuesta = client_solicitudes.get(LISTADO.format(id=uid(1)), headers=headers_servicio)

    assert respuesta.status_code == 403
    assert respuesta.json()["codigo"] == "SIN_PERMISOS"
    assert casos_solicitudes["listar"].llamadas == []


def test_listar_de_un_conductor_inexistente_es_404(
    client_solicitudes, casos_solicitudes, headers_operador
) -> None:
    casos_solicitudes["listar"].error = NoEncontrado("No existe el conductor 99")

    respuesta = client_solicitudes.get(LISTADO.format(id=uid(99)), headers=headers_operador)

    assert respuesta.status_code == 404
    assert respuesta.json()["codigo"] == "NO_ENCONTRADO"
