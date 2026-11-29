from app.dominio.errores import NoEncontrado

from tests.api.conftest import ID_CONDUCTOR, ID_VEHICULO

URL = f"/api/v1/conductores/{ID_CONDUCTOR}/vehiculos/{ID_VEHICULO}"


def test_obtiene_vehiculo(client, casos, headers_conductor) -> None:
    respuesta = client.get(URL, headers=headers_conductor)

    assert respuesta.status_code == 200
    cuerpo = respuesta.json()
    assert cuerpo["id"] == str(ID_VEHICULO)
    assert cuerpo["id_conductor"] == str(ID_CONDUCTOR)
    assert cuerpo["patente"] == "AB123CD"
    assert casos["obtener_vehiculo"].llamadas == [
        {"id_conductor": ID_CONDUCTOR, "id_vehiculo": ID_VEHICULO}
    ]


def test_vehiculo_inexistente_o_de_otro_conductor_responde_404(
    client,
    casos,
    headers_conductor,
) -> None:
    casos["obtener_vehiculo"].error = NoEncontrado(
        f"No existe el vehiculo {ID_VEHICULO} del conductor {ID_CONDUCTOR}"
    )

    respuesta = client.get(URL, headers=headers_conductor)

    assert respuesta.status_code == 404
    assert respuesta.json()["codigo"] == "NO_ENCONTRADO"
