"""Configuración de la integración con M4: apagada salvo que se indique la URL de M4."""

import pytest
from app.api.configuracion import Settings
from pydantic import ValidationError


@pytest.fixture
def entorno_base(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("KEYCLOAK_URL", "http://localhost:8080")
    monkeypatch.setenv("KEYCLOAK_REALM", "m3")
    monkeypatch.setenv("DATABASE_URL", "postgresql+psycopg://test:test@localhost:5432/test_db")
    monkeypatch.setenv("RATE_LIMIT_HMAC_SECRET", "test-hmac-secret-shared-by-all-api-tests")
    for variable in (
        "M4_BASE_URL",
        "M1_TOKEN_URL",
        "M1_CLIENT_ID",
        "M1_CLIENT_SECRET",
        "M4_TIMEOUT_SEGUNDOS",
        "M4_INTERVALO_SEGUNDOS",
    ):
        monkeypatch.delenv(variable, raising=False)


@pytest.fixture
def entorno_m4(entorno_base: None, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("M4_BASE_URL", "http://m4:8080")
    monkeypatch.setenv(
        "M1_TOKEN_URL", "http://m1:8080/realms/ds-2026-realm/protocol/openid-connect/token"
    )
    monkeypatch.setenv("M1_CLIENT_ID", "grupo-15")
    monkeypatch.setenv("M1_CLIENT_SECRET", "secreto-de-prueba")


def test_sin_url_de_m4_la_integracion_esta_apagada(entorno_base: None) -> None:
    settings = Settings(_env_file=None)

    assert settings.M4_BASE_URL is None
    assert settings.integracion_m4_habilitada is False


def test_con_la_url_y_las_credenciales_la_integracion_esta_encendida(entorno_m4: None) -> None:
    settings = Settings(_env_file=None)

    assert settings.integracion_m4_habilitada is True
    assert settings.M4_BASE_URL == "http://m4:8080"
    assert settings.M1_CLIENT_ID == "grupo-15"
    assert settings.M1_CLIENT_SECRET is not None
    assert settings.M1_CLIENT_SECRET.get_secret_value() == "secreto-de-prueba"


def test_los_valores_por_defecto_del_envio(entorno_m4: None) -> None:
    settings = Settings(_env_file=None)

    assert settings.M4_TIMEOUT_SEGUNDOS == 5
    assert settings.M4_INTERVALO_SEGUNDOS == 1


@pytest.mark.parametrize("faltante", ["M1_TOKEN_URL", "M1_CLIENT_ID", "M1_CLIENT_SECRET"])
def test_con_m4_encendido_faltan_las_credenciales_de_m1(
    entorno_m4: None, monkeypatch: pytest.MonkeyPatch, faltante: str
) -> None:
    monkeypatch.delenv(faltante)

    with pytest.raises(ValidationError, match=faltante):
        Settings(_env_file=None)


def test_el_secreto_de_m1_no_aparece_en_la_representacion(entorno_m4: None) -> None:
    assert "secreto-de-prueba" not in repr(Settings(_env_file=None))


@pytest.mark.parametrize("variable", ["M4_TIMEOUT_SEGUNDOS", "M4_INTERVALO_SEGUNDOS"])
def test_los_tiempos_deben_ser_positivos(
    entorno_m4: None, monkeypatch: pytest.MonkeyPatch, variable: str
) -> None:
    monkeypatch.setenv(variable, "0")

    with pytest.raises(ValidationError):
        Settings(_env_file=None)
