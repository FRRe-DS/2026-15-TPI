"""El realm que se importa en Azure debe emitir los IDs como UUID de texto."""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any
from uuid import UUID

REALM = (
    Path(__file__).resolve().parents[3]
    / "infra"
    / "terraform"
    / "templates"
    / "realm-azure.json.tftpl"
)


def _cargar() -> dict[str, Any]:
    return json.loads(REALM.read_text(encoding="utf-8"))


def _usuario(realm: dict[str, Any], username: str) -> dict[str, Any]:
    return next(usuario for usuario in realm["users"] if usuario["username"] == username)


def _mappers(realm: dict[str, Any]) -> dict[str, dict[str, Any]]:
    cliente = next(c for c in realm["clients"] if c["clientId"] == "m3-api")
    return {
        mapper["config"]["user.attribute"]: mapper
        for mapper in cliente["protocolMappers"]
        if mapper["config"].get("claim.name") == mapper["config"].get("user.attribute")
    }


def _perfil_de_usuario(realm: dict[str, Any]) -> dict[str, Any]:
    componente = realm["components"]["org.keycloak.userprofile.UserProfileProvider"][0]
    return json.loads(componente["config"]["kc.user.profile.config"][0])


def test_el_template_azure_es_json_valido() -> None:
    assert isinstance(_cargar(), dict)


def test_los_claims_de_ids_son_uuid_en_texto(seed_module: Any) -> None:
    realm = _cargar()
    mappers = _mappers(realm)

    assert {"id_operador", "id_conductor"} <= mappers.keys()
    assert all(mapper["config"]["jsonType.label"] == "String" for mapper in mappers.values())

    operador = _usuario(realm, "operador.m3")
    conductor = _usuario(realm, "conductor.m3")
    assert [UUID(valor) for valor in operador["attributes"]["id_operador"]] == [
        seed_module.ID_OPERADOR_SEED
    ]
    assert [UUID(valor) for valor in conductor["attributes"]["id_conductor"]] == [
        seed_module.ID_CONDUCTOR_PRUEBA
    ]


def test_el_user_profile_valida_uuid_y_no_enteros() -> None:
    perfil = _perfil_de_usuario(_cargar())
    atributos = {atributo["name"]: atributo for atributo in perfil["attributes"]}

    for nombre in ("id_operador", "id_conductor"):
        validaciones = atributos[nombre]["validations"]
        assert "pattern" in validaciones
        assert "integer" not in validaciones
