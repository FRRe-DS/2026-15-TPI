from uuid import uuid4

from app.dominio.errores import NoEncontrado

from tests.api.conftest import ID_CONDUCTOR

OTRO_ID = uuid4()
URL = f"/api/v1/conductores/{ID_CONDUCTOR}"


def test_obtiene_conductor(client, casos, headers_conductor) -> None:
    respuesta = client.get(URL, headers=headers_conductor)

    assert respuesta.status_code == 200
    assert respuesta.json()["id"] == str(ID_CONDUCTOR)
    assert respuesta.json()["email"] == "ana@example.com"
    assert casos["obtener_conductor"].llamadas == [{"id_conductor": ID_CONDUCTOR}]


def test_conductor_inexistente_responde_404(client, casos, headers_operador) -> None:
    casos["obtener_conductor"].error = NoEncontrado(f"No existe el conductor {OTRO_ID}")

    respuesta = client.get(f"/api/v1/conductores/{OTRO_ID}", headers=headers_operador)

    assert respuesta.status_code == 404
    cuerpo = respuesta.json()
    assert cuerpo["codigo"] == "NO_ENCONTRADO"
    assert cuerpo["mensaje"] == f"No existe el conductor {OTRO_ID}"
