from app.dominio.errores import NoEncontrado, PatenteDuplicada
from app.dominio.vehiculo import TipoServicio as TipoServicioDominio
from app.dominio.vehiculo import TipoVehiculo as TipoVehiculoDominio

from tests.api.conftest import ID_CONDUCTOR, ID_VEHICULO

URL = f"/api/v1/conductores/{ID_CONDUCTOR}/vehiculos"

PAYLOAD = {
    "tipo": "AUTO",
    "patente": "AB123CD",
    "marca": "Toyota",
    "modelo": "Corolla",
    "anio": 2020,
    "tipos_serv": ["PASAJEROS"],
}


def test_crea_vehiculo(client, casos, headers_conductor) -> None:
    respuesta = client.post(URL, json=PAYLOAD, headers=headers_conductor)

    assert respuesta.status_code == 201
    assert respuesta.headers["location"] == f"{URL}/{ID_VEHICULO}"

    cuerpo = respuesta.json()
    assert cuerpo["id"] == str(ID_VEHICULO)
    assert cuerpo["id_conductor"] == str(ID_CONDUCTOR)
    assert cuerpo["patente"] == "AB123CD"
    assert cuerpo["tipos_serv"] == [{"tipo": "PASAJEROS", "habilitado": False}]

    assert casos["registrar_vehiculo"].llamadas == [
        {
            "id_conductor": ID_CONDUCTOR,
            "tipo": TipoVehiculoDominio.AUTO,
            "patente": "AB123CD",
            "marca": "Toyota",
            "modelo": "Corolla",
            "anio": 2020,
            "tipos_servicio": [TipoServicioDominio.PASAJEROS],
        }
    ]


def test_sin_tipos_de_servicio_responde_400(client, headers_conductor) -> None:
    respuesta = client.post(
        URL,
        json={**PAYLOAD, "tipos_serv": []},
        headers=headers_conductor,
    )

    assert respuesta.status_code == 400
    assert respuesta.json()["codigo"] == "SOLICITUD_INVALIDA"


def test_conductor_inexistente_responde_404(client, casos, headers_conductor) -> None:
    casos["registrar_vehiculo"].error = NoEncontrado(f"No existe el conductor {ID_CONDUCTOR}")

    respuesta = client.post(URL, json=PAYLOAD, headers=headers_conductor)

    assert respuesta.status_code == 404
    assert respuesta.json()["codigo"] == "NO_ENCONTRADO"


def test_patente_duplicada_responde_409(client, casos, headers_conductor) -> None:
    casos["registrar_vehiculo"].error = PatenteDuplicada("La patente ya existe")

    respuesta = client.post(URL, json=PAYLOAD, headers=headers_conductor)

    assert respuesta.status_code == 409
    assert respuesta.json()["codigo"] == "PATENTE_DUPLICADA"
