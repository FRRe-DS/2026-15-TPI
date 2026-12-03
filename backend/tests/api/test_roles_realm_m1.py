"""Los roles del realm de M1 llegan por `roles` (módulos) o `realm_access.roles` (usuarios)."""

from __future__ import annotations

from datetime import UTC, datetime, timedelta
from types import SimpleNamespace
from typing import Annotated, Any

import jwt
import pytest
from app.api.main import crear_app
from app.api.seguridad import obtener_cliente_jwks, requerir_identidad
from app.aplicacion.politicas.acceso import Identidad
from cryptography.hazmat.primitives.asymmetric import rsa
from fastapi import APIRouter, Depends
from fastapi.testclient import TestClient

from tests.api.auth_fixtures import EMISOR_VALIDO, KID_PRUEBA
from tests.api.conftest import instalar_limitador_falso
from tests.ids import uid

URL_IDENTIDAD = "/api/v1/identidad"


@pytest.fixture
def cliente_identidad(cliente_jwks: SimpleNamespace, entorno: None) -> TestClient:
    router = APIRouter()

    @router.get("/identidad")
    def identidad(
        identidad: Annotated[Identidad, Depends(requerir_identidad)],
    ) -> dict[str, Any]:
        return {"roles": sorted(identidad.roles)}

    app = crear_app(routers=[router])
    app.dependency_overrides[obtener_cliente_jwks] = lambda: cliente_jwks
    instalar_limitador_falso(app)
    with TestClient(app) as test_client:
        yield test_client
    app.dependency_overrides.clear()


@pytest.fixture
def token_con(clave_rsa: rsa.RSAPrivateKey):
    """Firma un token con exactamente los claims de roles indicados."""

    def _token(**claims_de_roles: Any) -> dict[str, str]:
        ahora = datetime.now(UTC)
        payload = {
            "iss": EMISOR_VALIDO,
            "sub": "cliente-m1",
            "iat": int(ahora.timestamp()),
            "exp": ahora + timedelta(minutes=15),
            "azp": "m3-api",
            **claims_de_roles,
        }
        token = jwt.encode(payload, clave_rsa, algorithm="RS256", headers={"kid": KID_PRUEBA})
        return {"Authorization": f"Bearer {token}"}

    return _token


def test_token_de_modulo_con_roles_de_primer_nivel_se_reconoce(
    cliente_identidad: TestClient, token_con
) -> None:
    respuesta = cliente_identidad.get(URL_IDENTIDAD, headers=token_con(roles=["clientes-be"]))

    assert respuesta.status_code == 200, respuesta.text
    assert respuesta.json()["roles"] == ["clientes-be"]


def test_token_de_usuario_con_realm_access_sigue_reconociendose(
    cliente_identidad: TestClient, token_con
) -> None:
    headers = token_con(realm_access={"roles": ["conductor"]}, id_conductor=str(uid(1)))

    respuesta = cliente_identidad.get(URL_IDENTIDAD, headers=headers)

    assert respuesta.status_code == 200, respuesta.text
    assert respuesta.json()["roles"] == ["conductor"]


@pytest.mark.parametrize(
    ("rol_del_realm", "rol_de_m3"),
    [("CONDUCTOR", "conductor"), ("OPERADOR", "operador")],
)
def test_roles_de_usuario_en_mayuscula_del_realm_se_normalizan(
    cliente_identidad: TestClient, token_con, rol_del_realm: str, rol_de_m3: str
) -> None:
    headers = token_con(realm_access={"roles": [rol_del_realm]})

    respuesta = cliente_identidad.get(URL_IDENTIDAD, headers=headers)

    assert respuesta.status_code == 200, respuesta.text
    assert respuesta.json()["roles"] == [rol_de_m3]


def test_el_rol_servicio_del_realm_no_equivale_al_servicio_local(
    cliente_identidad: TestClient, token_con
) -> None:
    """M2 y M5 traen `SERVICIO` junto a su rol `*-be`; no debe darles el acceso del servicio."""
    headers = token_con(roles=["SERVICIO", "clientes-be"])

    respuesta = cliente_identidad.get(URL_IDENTIDAD, headers=headers)

    assert respuesta.status_code == 200, respuesta.text
    assert respuesta.json()["roles"] == ["clientes-be"]


def test_un_token_con_audiencia_de_otro_modulo_se_acepta(
    cliente_identidad: TestClient, token_con
) -> None:
    """El realm agrega `aud` según los scopes de cada grupo (p. ej. `m2-clientes` en M5)."""
    headers = token_con(roles=["solicitud-be"], aud="m2-clientes")

    respuesta = cliente_identidad.get(URL_IDENTIDAD, headers=headers)

    assert respuesta.status_code == 200, respuesta.text
    assert respuesta.json()["roles"] == ["solicitud-be"]


def test_se_combinan_los_roles_de_ambos_claims(cliente_identidad: TestClient, token_con) -> None:
    headers = token_con(roles=["ubicacion-be"], realm_access={"roles": ["OPERADOR"]})

    respuesta = cliente_identidad.get(URL_IDENTIDAD, headers=headers)

    assert respuesta.status_code == 200, respuesta.text
    assert respuesta.json()["roles"] == ["operador", "ubicacion-be"]


def test_un_rol_en_mayuscula_que_no_es_del_realm_no_se_acepta(
    cliente_identidad: TestClient, token_con
) -> None:
    respuesta = cliente_identidad.get(URL_IDENTIDAD, headers=token_con(roles=["CLIENTES-BE"]))

    assert respuesta.status_code == 403
