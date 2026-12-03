"""Endpoints de ofertas de solicitudes del contrato 3.0.1.

GET /conductores/{id_conductor}/solicitudes (operación `listarSolicitudesConductor`)
POST /solicitudes/ofertas/lotes (operación `recibirOfertas`)

No existe responder/rechazar solicitudes: M3 solo lista las ofertas de M5 y recibe el
lote. Todos los ids de ruta, token y cuerpo son UUID.
"""

from __future__ import annotations

from datetime import UTC, datetime
from types import SimpleNamespace
from uuid import UUID, uuid4

import pytest
from app.api import dependencias
from app.api.main import crear_app
from app.api.seguridad import obtener_cliente_jwks
from app.aplicacion.casos_de_uso.recibir_ofertas import OfertaRecibida
from app.aplicacion.casos_de_uso.resultados import ResultadoLoteOfertas
from app.dominio.errores import (
    ConductorNoHabilitado,
    DatosInvalidos,
    NoEncontrado,
    SolicitudDuplicada,
)
from app.dominio.solicitud import EstadoSolicitud, Solicitud
from app.dominio.vehiculo import TipoVehiculo
from fastapi.testclient import TestClient

from tests.api.conftest import (
    CasoDeUsoFalso,
    devolver_caso,
    instalar_limitador_falso,
)
from tests.ids import uid

ID_CONDUCTOR = uid(1)
LISTADO = "/api/v1/conductores/{id_conductor}/solicitudes"
OFERTAS = "/api/v1/solicitudes/ofertas/lotes"
VENCE_EN = datetime(2026, 10, 3, 18, 45, 30, tzinfo=UTC)
VENCE_TEXTO = "2026-10-03T18:45:30Z"
OTRO_ID = uuid4()
PROVEEDORES = {
    "listar": dependencias.obtener_caso_listar_solicitudes_conductor,
    "recibir": dependencias.obtener_caso_recibir_ofertas,
}


def solicitud(**cambios) -> Solicitud:
    datos = {
        "id": uuid4(),
        "solicitud_id": uuid4(),
        "id_conductor": ID_CONDUCTOR,
        "tipo_vehiculo": TipoVehiculo.AUTO,
        "origen_latitud": -34.6037,
        "origen_longitud": -58.3816,
        "destino_latitud": -34.6038,
        "destino_longitud": -58.3817,
        "vence_en": VENCE_EN,
    }
    datos.update(cambios)
    return Solicitud(**datos)


def cuerpo_lote(**cambios) -> dict:
    datos = {
        "solicitud_id": str(uuid4()),
        "origen_latitud": -34.6037,
        "origen_longitud": -58.3816,
        "destino_latitud": -34.6038,
        "destino_longitud": -58.3817,
        "tipo_vehiculo": "AUTO",
        "ofertas": [{"oferta_id": str(uuid4()), "conductor_id": str(ID_CONDUCTOR)}],
        "vence_en": VENCE_TEXTO,
    }
    datos.update(cambios)
    return datos


@pytest.fixture
def casos_solicitudes() -> dict[str, CasoDeUsoFalso]:
    return {
        "listar": CasoDeUsoFalso([solicitud()]),
        "recibir": CasoDeUsoFalso(ResultadoLoteOfertas(solicitud_id=uuid4(), ofertas_recibidas=1)),
    }


@pytest.fixture
def client_solicitudes(
    casos_solicitudes: dict[str, CasoDeUsoFalso],
    cliente_jwks: SimpleNamespace,
    entorno: None,
) -> TestClient:
    app = crear_app()
    app.dependency_overrides[obtener_cliente_jwks] = lambda: cliente_jwks
    instalar_limitador_falso(app)
    for clave, proveedor in PROVEEDORES.items():
        app.dependency_overrides[proveedor] = devolver_caso(casos_solicitudes[clave])
    with TestClient(app) as test_client:
        yield test_client
    app.dependency_overrides.clear()


# --- GET /conductores/{id}/solicitudes ----------------------------------------------


def test_listar_devuelve_las_ofertas_con_ids_uuid(
    client_solicitudes, casos_solicitudes, headers_conductor_de
) -> None:
    oferta = solicitud()
    casos_solicitudes["listar"].resultado = [oferta]

    respuesta = client_solicitudes.get(
        LISTADO.format(id_conductor=ID_CONDUCTOR), headers=headers_conductor_de(ID_CONDUCTOR)
    )

    assert respuesta.status_code == 200
    assert respuesta.json() == [
        {
            "oferta_id": str(oferta.id),
            "solicitud_id": str(oferta.solicitud_id),
            "id_conductor": str(oferta.id_conductor),
            "tipo_vehiculo": "AUTO",
            "origen_latitud": -34.6037,
            "origen_longitud": -58.3816,
            "destino_latitud": -34.6038,
            "destino_longitud": -58.3817,
            "estado": "PENDIENTE",
            "vence_en": VENCE_TEXTO,
        }
    ]
    assert casos_solicitudes["listar"].llamadas == [{"id_conductor": ID_CONDUCTOR, "estado": None}]


def test_listar_serializa_pendientes_y_vencidas(
    client_solicitudes, casos_solicitudes, headers_operador
) -> None:
    pendiente = solicitud()
    vencida = solicitud(estado=EstadoSolicitud.VENCIDA)
    casos_solicitudes["listar"].resultado = [pendiente, vencida]

    respuesta = client_solicitudes.get(
        LISTADO.format(id_conductor=ID_CONDUCTOR), headers=headers_operador
    )

    assert respuesta.status_code == 200
    por_oferta = {solicitud["oferta_id"]: solicitud for solicitud in respuesta.json()}
    assert por_oferta[str(pendiente.id)]["estado"] == "PENDIENTE"
    assert por_oferta[str(vencida.id)]["estado"] == "VENCIDA"
    assert all(
        "respuesta" not in s and "hora_rta" not in s and "id_viaje" not in s
        for s in respuesta.json()
    )


def test_listar_admite_el_filtro_estado(
    client_solicitudes, casos_solicitudes, headers_operador
) -> None:
    respuesta = client_solicitudes.get(
        LISTADO.format(id_conductor=ID_CONDUCTOR),
        params={"estado": "VENCIDA"},
        headers=headers_operador,
    )

    assert respuesta.status_code == 200
    assert casos_solicitudes["listar"].llamadas == [
        {"id_conductor": ID_CONDUCTOR, "estado": EstadoSolicitud.VENCIDA}
    ]


def test_listar_con_estado_invalido_es_400(
    client_solicitudes, casos_solicitudes, headers_operador
) -> None:
    respuesta = client_solicitudes.get(
        LISTADO.format(id_conductor=ID_CONDUCTOR),
        params={"estado": "ACEPTADO"},
        headers=headers_operador,
    )

    assert respuesta.status_code == 400
    assert respuesta.json()["codigo"] == "SOLICITUD_INVALIDA"
    assert casos_solicitudes["listar"].llamadas == []


def test_listar_con_id_de_ruta_no_uuid_es_400(
    client_solicitudes, casos_solicitudes, headers_operador
) -> None:
    respuesta = client_solicitudes.get(
        LISTADO.format(id_conductor="no-uuid"), headers=headers_operador
    )

    assert respuesta.status_code == 400
    assert respuesta.json()["codigo"] == "SOLICITUD_INVALIDA"
    assert casos_solicitudes["listar"].llamadas == []


def test_el_conductor_lista_solo_las_suyas(
    client_solicitudes, casos_solicitudes, headers_conductor_de
) -> None:
    respuesta = client_solicitudes.get(
        LISTADO.format(id_conductor=OTRO_ID), headers=headers_conductor_de(ID_CONDUCTOR)
    )

    assert respuesta.status_code == 403
    assert respuesta.json()["codigo"] == "ACCESO_PROHIBIDO"
    assert casos_solicitudes["listar"].llamadas == []


def test_el_servicio_no_lista_solicitudes(
    client_solicitudes, casos_solicitudes, headers_servicio
) -> None:
    respuesta = client_solicitudes.get(
        LISTADO.format(id_conductor=ID_CONDUCTOR), headers=headers_servicio
    )

    assert respuesta.status_code == 403
    assert respuesta.json()["codigo"] == "SIN_PERMISOS"
    assert casos_solicitudes["listar"].llamadas == []


def test_listar_de_un_conductor_inexistente_es_404(
    client_solicitudes, casos_solicitudes, headers_operador
) -> None:
    casos_solicitudes["listar"].error = NoEncontrado(f"No existe el conductor {OTRO_ID}")

    respuesta = client_solicitudes.get(
        LISTADO.format(id_conductor=OTRO_ID), headers=headers_operador
    )

    assert respuesta.status_code == 404
    assert respuesta.json()["codigo"] == "NO_ENCONTRADO"


# --- POST /solicitudes/ofertas/lotes ---------------------------------------------------


def test_recibir_ofertas_devuelve_el_resultado_y_pasa_los_uuids(
    client_solicitudes, casos_solicitudes, headers_servicio
) -> None:
    cuerpo = cuerpo_lote()
    esperado = casos_solicitudes["recibir"].resultado

    respuesta = client_solicitudes.post(OFERTAS, json=cuerpo, headers=headers_servicio)

    assert respuesta.status_code == 200
    assert respuesta.json() == {
        "solicitud_id": str(esperado.solicitud_id),
        "ofertas_recibidas": 1,
    }
    [llamada] = casos_solicitudes["recibir"].llamadas
    assert llamada["solicitud_id"] == UUID(cuerpo["solicitud_id"])
    assert isinstance(llamada["solicitud_id"], UUID)
    assert llamada["tipo_vehiculo"] is TipoVehiculo.AUTO
    assert llamada["origen_latitud"] == -34.6037
    assert llamada["destino_latitud"] == -34.6038
    assert llamada["vence_en"] == VENCE_EN
    assert llamada["ofertas"] == [
        OfertaRecibida(
            oferta_id=UUID(cuerpo["ofertas"][0]["oferta_id"]),
            conductor_id=ID_CONDUCTOR,
        )
    ]


def test_mas_de_50_ofertas_llegan_al_caso_de_uso_que_responde_422(
    client_solicitudes, casos_solicitudes, headers_servicio
) -> None:
    cuerpo = cuerpo_lote()
    cuerpo["ofertas"] = [
        {"oferta_id": str(uuid4()), "conductor_id": str(uuid4())} for _ in range(51)
    ]
    casos_solicitudes["recibir"].error = DatosInvalidos("El lote debe tener entre 1 y 50 ofertas")

    respuesta = client_solicitudes.post(OFERTAS, json=cuerpo, headers=headers_servicio)

    assert respuesta.status_code == 422
    assert respuesta.json()["codigo"] == "DATOS_INVALIDOS"
    assert len(casos_solicitudes["recibir"].llamadas) == 1


def test_la_ruta_vieja_de_los_lotes_ya_no_existe(
    client_solicitudes, casos_solicitudes, headers_servicio
) -> None:
    respuesta = client_solicitudes.post(
        "/api/v1/solicitudes", json=cuerpo_lote(), headers=headers_servicio
    )

    assert respuesta.status_code == 404
    assert casos_solicitudes["recibir"].llamadas == []


def test_solo_el_rol_servicio_recibe_ofertas(
    client_solicitudes, casos_solicitudes, headers_conductor_de, headers_operador
) -> None:
    for headers in (headers_conductor_de(ID_CONDUCTOR), headers_operador):
        respuesta = client_solicitudes.post(OFERTAS, json=cuerpo_lote(), headers=headers)
        assert respuesta.status_code == 403
        assert respuesta.json()["codigo"] == "SIN_PERMISOS"
    assert casos_solicitudes["recibir"].llamadas == []


def test_m5_con_rol_solicitud_be_tambien_recibe_ofertas(
    client_solicitudes, casos_solicitudes, headers_m1
) -> None:
    respuesta = client_solicitudes.post(
        OFERTAS, json=cuerpo_lote(), headers=headers_m1("solicitud-be")
    )

    assert respuesta.status_code == 200
    assert len(casos_solicitudes["recibir"].llamadas) == 1


@pytest.mark.parametrize("rol", ["clientes-be", "ubicacion-be", "conductores-be"])
def test_otros_modulos_no_reciben_ofertas(
    client_solicitudes, casos_solicitudes, headers_m1, rol
) -> None:
    respuesta = client_solicitudes.post(OFERTAS, json=cuerpo_lote(), headers=headers_m1(rol))

    assert respuesta.status_code == 403
    assert respuesta.json()["codigo"] == "SIN_PERMISOS"
    assert casos_solicitudes["recibir"].llamadas == []


def test_recibir_ofertas_con_token_de_servicio_sin_identidad_de_conductor(
    client_solicitudes, crear_token
) -> None:
    token = crear_token(roles=["servicio"])
    respuesta = client_solicitudes.post(
        OFERTAS, json=cuerpo_lote(), headers={"Authorization": f"Bearer {token}"}
    )

    assert respuesta.status_code == 200


@pytest.mark.parametrize(
    "cuerpo",
    [
        {},
        {"solicitud_id": "no-uuid"},
        {"ofertas": []},
        {"ofertas": [{"oferta_id": str(uuid4()), "conductor_id": 1}]},
        {"origen_latitud": 91},
        {"origen_longitud": -181},
        {"destino_latitud": 91},
        {"destino_longitud": 181},
        {"vence_en": "2026-10-03T18:45:30"},
    ],
    ids=[
        "vacio",
        "solicitud-id",
        "sin-ofertas",
        "conductor-id",
        "latitud",
        "longitud",
        "destino-latitud",
        "destino-longitud",
        "vence-sin-zona",
    ],
)
def test_recibir_ofertas_con_cuerpo_invalido_es_400(
    client_solicitudes, casos_solicitudes, headers_servicio, cuerpo
) -> None:
    respuesta = client_solicitudes.post(OFERTAS, json=cuerpo, headers=headers_servicio)

    assert respuesta.status_code == 400
    assert respuesta.json()["codigo"] == "SOLICITUD_INVALIDA"
    assert casos_solicitudes["recibir"].llamadas == []


@pytest.mark.parametrize(
    ("error", "status_code", "codigo"),
    [
        (NoEncontrado("No existe el conductor"), 404, "NO_ENCONTRADO"),
        (SolicitudDuplicada("La oferta ya existe"), 409, "SOLICITUD_DUPLICADA"),
        (DatosInvalidos("La coordenada es inválida"), 422, "DATOS_INVALIDOS"),
        (ConductorNoHabilitado("No está habilitado"), 422, "CONDUCTOR_NO_HABILITADO"),
    ],
    ids=["404", "409", "422-datos", "422-habilitacion"],
)
def test_recibir_ofertas_mapea_los_erros_del_caso_de_uso(
    client_solicitudes, casos_solicitudes, headers_servicio, error, status_code, codigo
) -> None:
    casos_solicitudes["recibir"].error = error

    respuesta = client_solicitudes.post(OFERTAS, json=cuerpo_lote(), headers=headers_servicio)

    assert respuesta.status_code == status_code
    assert respuesta.json()["codigo"] == codigo
