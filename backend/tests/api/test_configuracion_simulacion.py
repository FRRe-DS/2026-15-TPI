"""Configuración del movimiento simulado de la ubicación: apagado salvo que se lo active."""

import pytest
from app.api.configuracion import Settings
from pydantic import ValidationError

VARIABLES = (
    "SIMULACION_MOVIMIENTO_ACTIVA",
    "SIMULACION_INTERVALO_SEGUNDOS",
    "SIMULACION_VELOCIDAD_MERODEO_KMH",
    "SIMULACION_VELOCIDAD_VIAJE_KMH",
)


@pytest.fixture
def entorno_base(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("KEYCLOAK_URL", "http://localhost:8080")
    monkeypatch.setenv("KEYCLOAK_REALM", "m3")
    monkeypatch.setenv("DATABASE_URL", "postgresql+psycopg://test:test@localhost:5432/test_db")
    monkeypatch.setenv("RATE_LIMIT_HMAC_SECRET", "test-hmac-secret-shared-by-all-api-tests")
    for variable in VARIABLES:
        monkeypatch.delenv(variable, raising=False)


def test_por_defecto_el_movimiento_esta_apagado_con_sus_valores_recomendados(
    entorno_base: None,
) -> None:
    settings = Settings(_env_file=None)

    assert settings.SIMULACION_MOVIMIENTO_ACTIVA is False
    assert settings.SIMULACION_INTERVALO_SEGUNDOS == 5
    assert settings.SIMULACION_VELOCIDAD_MERODEO_KMH == 15
    assert settings.SIMULACION_VELOCIDAD_VIAJE_KMH == 50


def test_se_puede_activar_y_ajustar_desde_el_entorno(
    entorno_base: None, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv("SIMULACION_MOVIMIENTO_ACTIVA", "true")
    monkeypatch.setenv("SIMULACION_INTERVALO_SEGUNDOS", "2")
    monkeypatch.setenv("SIMULACION_VELOCIDAD_VIAJE_KMH", "80")

    settings = Settings(_env_file=None)

    assert settings.SIMULACION_MOVIMIENTO_ACTIVA is True
    assert settings.SIMULACION_INTERVALO_SEGUNDOS == 2
    assert settings.SIMULACION_VELOCIDAD_VIAJE_KMH == 80


@pytest.mark.parametrize("variable", VARIABLES[1:])
def test_los_tiempos_y_velocidades_deben_ser_positivos(
    entorno_base: None, monkeypatch: pytest.MonkeyPatch, variable: str
) -> None:
    monkeypatch.setenv(variable, "0")

    with pytest.raises(ValidationError, match=variable):
        Settings(_env_file=None)
