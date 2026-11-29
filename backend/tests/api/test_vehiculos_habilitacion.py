from datetime import UTC, datetime

from app.aplicacion.casos_de_uso.resultados import HabilitacionVehiculoEventos
from app.dominio.errores import NoEncontrado, TransicionInvalida
from app.dominio.habilitacion import (
    AccionHabilitacion,
    EstadoHabilitacion,
    EventoHabilitacion,
)

from tests.api.conftest import ID_CONDUCTOR, ID_OPERADOR, ID_VEHICULO

URL = f"/api/v1/conductores/{ID_CONDUCTOR}/vehiculos/{ID_VEHICULO}/habilitacion"

EVENTO = EventoHabilitacion(
    accion=AccionHabilitacion.APROBAR,
    estado_anterior=EstadoHabilitacion.PENDIENTE,
    estado_nuevo=EstadoHabilitacion.APROBADA,
    motivo="Vehículo en regla",
    id_operador=ID_OPERADOR,
    fecha=datetime(2026, 10, 22, 12, 0, tzinfo=UTC),
)


def test_operador_habilita_vehiculo(client, casos, headers_operador) -> None:
    casos["accionar_habilitacion_vehiculo"].resultado = HabilitacionVehiculoEventos(
        id_vehiculo=ID_VEHICULO,
        estado=EstadoHabilitacion.APROBADA,
        eventos=[EVENTO],
    )

    respuesta = client.post(
        URL,
        json={"accion": "APROBAR", "motivo": "Vehículo en regla"},
        headers=headers_operador,
    )

    assert respuesta.status_code == 200
    cuerpo = respuesta.json()
    assert cuerpo["id_vehiculo"] == str(ID_VEHICULO)
    assert cuerpo["estado"] == "APROBADA"
    assert cuerpo["eventos"][0]["accion"] == "APROBAR"
    assert cuerpo["eventos"][0]["id_operador"] == str(ID_OPERADOR)

    assert casos["accionar_habilitacion_vehiculo"].llamadas == [
        {
            "id_conductor": ID_CONDUCTOR,
            "id_vehiculo": ID_VEHICULO,
            "accion": AccionHabilitacion.APROBAR,
            "motivo": "Vehículo en regla",
            "id_operador": ID_OPERADOR,
        }
    ]


def test_conductor_no_puede_habilitar_vehiculo(client, headers_conductor) -> None:
    respuesta = client.post(
        URL,
        json={"accion": "APROBAR", "motivo": "Prueba"},
        headers=headers_conductor,
    )

    assert respuesta.status_code == 403
    assert respuesta.json()["codigo"] == "SIN_PERMISOS"


def test_motivo_vacio_responde_400(client, headers_operador) -> None:
    respuesta = client.post(
        URL,
        json={"accion": "APROBAR", "motivo": ""},
        headers=headers_operador,
    )

    assert respuesta.status_code == 400
    assert respuesta.json()["codigo"] == "SOLICITUD_INVALIDA"


def test_vehiculo_inexistente_responde_404(client, casos, headers_operador) -> None:
    casos["accionar_habilitacion_vehiculo"].error = NoEncontrado(
        f"No existe el vehiculo {ID_VEHICULO} del conductor {ID_CONDUCTOR}"
    )

    respuesta = client.post(
        URL,
        json={"accion": "APROBAR", "motivo": "Prueba"},
        headers=headers_operador,
    )

    assert respuesta.status_code == 404
    assert respuesta.json()["codigo"] == "NO_ENCONTRADO"


def test_transicion_invalida_responde_409(client, casos, headers_operador) -> None:
    casos["accionar_habilitacion_vehiculo"].error = TransicionInvalida(
        "La acción no está permitida"
    )

    respuesta = client.post(
        URL,
        json={"accion": "APROBAR", "motivo": "Prueba"},
        headers=headers_operador,
    )

    assert respuesta.status_code == 409
    assert respuesta.json()["codigo"] == "TRANSICION_INVALIDA"
