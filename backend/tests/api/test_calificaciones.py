"""Endpoints de calificaciones del contrato 3.0.1.

POST /conductores/{id_conductor}/calificaciones (operación `calificarConductor`)
POST /conductores/{id_conductor}/calificaciones-cliente (operación `calificarCliente`)
"""

from __future__ import annotations

from datetime import UTC, datetime
from types import SimpleNamespace
from uuid import UUID, uuid4

import pytest
from app.api import dependencias
from app.api.main import crear_app
from app.api.seguridad import obtener_cliente_jwks
from app.dominio.calificacion import Calificacion, CalificacionCliente
from app.dominio.errores import CalificacionDuplicada, DatosInvalidos, NoEncontrado
from fastapi.testclient import TestClient

from tests.api.conftest import (
    CasoDeUsoFalso,
    devolver_caso,
    instalar_limitador_falso,
)
from tests.ids import uid

ID_CONDUCTOR = uid(1)
CALIFICACIONES = "/api/v1/conductores/{id_conductor}/calificaciones"
CALIFICACIONES_CLIENTE = "/api/v1/conductores/{id_conductor}/calificaciones-cliente"
FECHA = datetime(2026, 11, 20, 22, 10, tzinfo=UTC)
ID_VIAJE = uuid4()
ID_CLIENTE = uuid4()
PROVEEDORES = {
    "conductor": dependencias.obtener_caso_calificar_conductor,
    "cliente": dependencias.obtener_caso_calificar_cliente,
}


def calificacion(**cambios) -> Calificacion:
    datos = {
        "id": uuid4(),
        "id_conductor": ID_CONDUCTOR,
        "id_viaje": ID_VIAJE,
        "puntaje": 5,
        "fecha": FECHA,
    }
    datos.update(cambios)
    return Calificacion(**datos)


def calificacion_cliente(**cambios) -> CalificacionCliente:
    datos = {
        "id": uuid4(),
        "id_conductor": ID_CONDUCTOR,
        "id_viaje": ID_VIAJE,
        "id_cliente": ID_CLIENTE,
        "puntaje_cli": 4,
        "comentario_cli": "Puntual y amable.",
        "fecha": FECHA,
    }
    datos.update(cambios)
    return CalificacionCliente(**datos)


@pytest.fixture
def casos() -> dict[str, CasoDeUsoFalso]:
    return {
        "conductor": CasoDeUsoFalso(calificacion()),
        "cliente": CasoDeUsoFalso(calificacion_cliente()),
    }


@pytest.fixture
def client_calificaciones(
    casos: dict[str, CasoDeUsoFalso],
    cliente_jwks: SimpleNamespace,
    entorno: None,
) -> TestClient:
    app = crear_app()
    app.dependency_overrides[obtener_cliente_jwks] = lambda: cliente_jwks
    instalar_limitador_falso(app)
    for clave, proveedor in PROVEEDORES.items():
        app.dependency_overrides[proveedor] = devolver_caso(casos[clave])
    with TestClient(app) as test_client:
        yield test_client
    app.dependency_overrides.clear()


@pytest.fixture
def cuerpo_conductor() -> dict:
    return {"id_viaje": str(ID_VIAJE), "puntaje": 5}


@pytest.fixture
def cuerpo_cliente() -> dict:
    return {
        "id_viaje": str(ID_VIAJE),
        "id_cliente": str(ID_CLIENTE),
        "puntaje_cli": 4,
        "comentario_cli": "Puntual y amable.",
    }


def test_el_servicio_registra_la_calificacion_del_conductor(
    client_calificaciones, casos, headers_servicio, cuerpo_conductor
) -> None:
    esperada = calificacion()
    casos["conductor"].resultado = esperada

    respuesta = client_calificaciones.post(
        CALIFICACIONES.format(id_conductor=ID_CONDUCTOR),
        json=cuerpo_conductor,
        headers=headers_servicio,
    )

    assert respuesta.status_code == 201
    assert respuesta.json() == {
        "id": str(esperada.id),
        "id_viaje": str(ID_VIAJE),
        "id_conductor": str(ID_CONDUCTOR),
        "puntaje": 5,
        "fecha": "2026-11-20T22:10:00Z",
    }
    assert casos["conductor"].llamadas == [
        {"id_conductor": ID_CONDUCTOR, "id_viaje": ID_VIAJE, "puntaje": 5}
    ]


@pytest.mark.parametrize(
    ("error", "codigo"),
    [
        (CalificacionDuplicada("El viaje ya fue calificado"), "CALIFICACION_DUPLICADA"),
        (DatosInvalidos("El puntaje debe estar entre 1 y 5"), "DATOS_INVALIDOS"),
        (NoEncontrado("No existe el conductor"), "NO_ENCONTRADO"),
    ],
)
def test_errores_de_la_calificacion_del_conductor(
    client_calificaciones,
    casos,
    headers_servicio,
    cuerpo_conductor,
    error,
    codigo,
) -> None:
    casos["conductor"].error = error
    respuesta = client_calificaciones.post(
        CALIFICACIONES.format(id_conductor=ID_CONDUCTOR),
        json=cuerpo_conductor,
        headers=headers_servicio,
    )

    assert (
        respuesta.status_code
        == {
            "CALIFICACION_DUPLICADA": 409,
            "DATOS_INVALIDOS": 422,
            "NO_ENCONTRADO": 404,
        }[codigo]
    )
    assert respuesta.json()["codigo"] == codigo


def test_un_token_de_conductor_no_puede_calificar_al_conductor(
    client_calificaciones, headers_conductor, cuerpo_conductor
) -> None:
    respuesta = client_calificaciones.post(
        CALIFICACIONES.format(id_conductor=ID_CONDUCTOR),
        json=cuerpo_conductor,
        headers=headers_conductor,
    )

    assert respuesta.status_code == 403
    assert respuesta.json()["codigo"] == "SIN_PERMISOS"


def test_m2_con_rol_clientes_be_califica_al_conductor(
    client_calificaciones, casos, headers_m1, cuerpo_conductor
) -> None:
    esperada = calificacion()
    casos["conductor"].resultado = esperada

    respuesta = client_calificaciones.post(
        CALIFICACIONES.format(id_conductor=ID_CONDUCTOR),
        json=cuerpo_conductor,
        headers=headers_m1("clientes-be"),
    )

    assert respuesta.status_code == 201
    assert respuesta.json()["id"] == str(esperada.id)


@pytest.mark.parametrize("rol", ["solicitud-be", "ubicacion-be", "conductores-be"])
def test_otros_modulos_no_califican_al_conductor(
    client_calificaciones, casos, headers_m1, cuerpo_conductor, rol
) -> None:
    respuesta = client_calificaciones.post(
        CALIFICACIONES.format(id_conductor=ID_CONDUCTOR),
        json=cuerpo_conductor,
        headers=headers_m1(rol),
    )

    assert respuesta.status_code == 403
    assert respuesta.json()["codigo"] == "SIN_PERMISOS"
    assert casos["conductor"].llamadas == []


def test_el_propio_conductor_registra_la_calificacion_al_cliente(
    client_calificaciones, casos, headers_conductor_de, cuerpo_cliente
) -> None:
    esperada = calificacion_cliente()
    casos["cliente"].resultado = esperada

    respuesta = client_calificaciones.post(
        CALIFICACIONES_CLIENTE.format(id_conductor=ID_CONDUCTOR),
        json=cuerpo_cliente,
        headers=headers_conductor_de(ID_CONDUCTOR),
    )

    assert respuesta.status_code == 201
    assert respuesta.json() == {
        "id": str(esperada.id),
        "id_viaje": str(ID_VIAJE),
        "id_conductor": str(ID_CONDUCTOR),
        "id_cliente": str(ID_CLIENTE),
        "puntaje_cli": 4,
        "comentario_cli": "Puntual y amable.",
        "fecha": "2026-11-20T22:10:00Z",
    }
    assert casos["cliente"].llamadas == [
        {
            "id_conductor": ID_CONDUCTOR,
            "id_viaje": ID_VIAJE,
            "id_cliente": ID_CLIENTE,
            "puntaje_cli": 4,
            "comentario_cli": "Puntual y amable.",
        }
    ]


def test_un_operador_tambien_puede_calificar_al_cliente(
    client_calificaciones, headers_operador, cuerpo_cliente
) -> None:
    respuesta = client_calificaciones.post(
        CALIFICACIONES_CLIENTE.format(id_conductor=ID_CONDUCTOR),
        json=cuerpo_cliente,
        headers=headers_operador,
    )

    assert respuesta.status_code == 201


def test_el_servicio_no_puede_calificar_al_cliente(
    client_calificaciones, headers_servicio, cuerpo_cliente
) -> None:
    respuesta = client_calificaciones.post(
        CALIFICACIONES_CLIENTE.format(id_conductor=ID_CONDUCTOR),
        json=cuerpo_cliente,
        headers=headers_servicio,
    )

    assert respuesta.status_code == 403


def test_un_conductor_no_puede_calificar_al_cliente_de_otro_conductor(
    client_calificaciones, headers_conductor_de, cuerpo_cliente
) -> None:
    respuesta = client_calificaciones.post(
        CALIFICACIONES_CLIENTE.format(id_conductor=uuid4()),
        json=cuerpo_cliente,
        headers=headers_conductor_de(ID_CONDUCTOR),
    )

    assert respuesta.status_code == 403
    assert respuesta.json()["codigo"] == "ACCESO_PROHIBIDO"


def test_reenvio_identico_devuelve_la_misma_calificacion(
    client_calificaciones, casos, headers_servicio, cuerpo_conductor
) -> None:
    esperada = calificacion()
    casos["conductor"].resultado = esperada
    url = CALIFICACIONES.format(id_conductor=ID_CONDUCTOR)

    primera = client_calificaciones.post(url, json=cuerpo_conductor, headers=headers_servicio)
    segunda = client_calificaciones.post(url, json=cuerpo_conductor, headers=headers_servicio)

    assert primera.status_code == 201
    assert segunda.status_code == 201
    assert primera.json() == segunda.json()


@pytest.mark.parametrize(
    ("ruta", "cuerpo", "headers"),
    [
        (CALIFICACIONES, {"id_viaje": str(ID_VIAJE)}, "headers_servicio"),
        (CALIFICACIONES, {"puntaje": 5}, "headers_servicio"),
        (CALIFICACIONES_CLIENTE, {"id_viaje": str(ID_VIAJE)}, "headers_conductor"),
        (CALIFICACIONES, {"id_viaje": str(ID_VIAJE), "puntaje": True}, "headers_servicio"),
        (CALIFICACIONES, {"id_viaje": str(ID_VIAJE), "puntaje": "5"}, "headers_servicio"),
        (CALIFICACIONES, {"id_viaje": str(ID_VIAJE), "puntaje": 5.0}, "headers_servicio"),
        (
            CALIFICACIONES_CLIENTE,
            {"id_viaje": str(ID_VIAJE), "id_cliente": str(ID_VIAJE), "puntaje_cli": True},
            "headers_conductor",
        ),
        (
            CALIFICACIONES_CLIENTE,
            {"id_viaje": str(ID_VIAJE), "id_cliente": str(ID_VIAJE), "puntaje_cli": "4"},
            "headers_conductor",
        ),
    ],
)
def test_cuerpos_invalidos_responden_400(
    client_calificaciones, request, ruta, cuerpo, headers
) -> None:
    respuesta = client_calificaciones.post(
        ruta.format(id_conductor=ID_CONDUCTOR),
        json=cuerpo,
        headers=request.getfixturevalue(headers),
    )

    assert respuesta.status_code == 400
    assert respuesta.json()["codigo"] == "SOLICITUD_INVALIDA"


def test_los_ids_de_la_respuesta_son_uuid(
    client_calificaciones, headers_servicio, cuerpo_conductor
):
    respuesta = client_calificaciones.post(
        CALIFICACIONES.format(id_conductor=ID_CONDUCTOR),
        json=cuerpo_conductor,
        headers=headers_servicio,
    )

    assert all(
        isinstance(UUID(respuesta.json()[clave]), UUID)
        for clave in ("id", "id_viaje", "id_conductor")
    )
