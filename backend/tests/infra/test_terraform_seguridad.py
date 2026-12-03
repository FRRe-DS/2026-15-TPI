"""Regresiones de los hallazgos de seguridad de la infraestructura Azure."""

from pathlib import Path

RAIZ = Path(__file__).resolve().parents[3] / "infra" / "terraform"


def _leer(nombre: str) -> str:
    return (RAIZ / nombre).read_text(encoding="utf-8")


def test_postgresql_no_esta_expuesto_publicamente() -> None:
    base_de_datos = _leer("database.tf")
    red = _leer("network.tf")

    assert "public_network_access_enabled = false" in base_de_datos
    assert "azurerm_postgresql_flexible_server_firewall_rule" not in base_de_datos
    assert 'subresource_names              = ["postgresqlServer"]' in red
    assert "privatelink.postgres.database.azure.com" in red


def test_la_api_y_keycloak_usan_roles_sql_separados() -> None:
    api = _leer("app.tf")
    keycloak = _leer("keycloak.tf")

    assert "value = local.m3_database_url" in api
    assert "value = local.m3_db_user" in api
    assert "value = local.keycloak_db_user" in keycloak
    assert 'name  = "KC_DB_USERNAME"' in keycloak
    assert (
        "value = var.postgres_admin_username"
        not in keycloak.split('name  = "KC_DB_USERNAME"')[1][:200]
    )


def test_la_api_no_confia_en_un_x_forwarded_for_arbitrario() -> None:
    api = _leer("app.tf")

    assert "FORWARDED_ALLOW_IPS" not in api
    assert "--proxy-headers" not in api
    assert 'name  = "TRUST_X_FORWARDED_FOR"' in api
    assert 'value = "true"' in api


def test_el_bootstrap_transfiere_los_objetos_existentes_al_rol_de_la_app() -> None:
    for nombre in ("app.tf", "keycloak.tf"):
        infraestructura = _leer(nombre)

        # El administrador necesita SET ROLE para poder cambiar la propiedad.
        assert "GRANT %I TO %I" in infraestructura
        assert "REASSIGN OWNED BY %I TO %I" in infraestructura
        assert "ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO %I" in (
            infraestructura
        )
        assert "REVOKE %I FROM %I" in infraestructura


def test_los_container_apps_esperan_el_dns_privado_de_postgres() -> None:
    for nombre in ("app.tf", "keycloak.tf"):
        infraestructura = _leer(nombre)

        assert "azurerm_private_dns_zone_virtual_network_link.postgres" in infraestructura
