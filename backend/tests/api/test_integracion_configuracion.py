from uuid import uuid4

from app.api import dependencias
from app.api.configuracion import Settings
from app.api.seguridad import obtener_cliente_jwks
from app.infraestructura.repositorios.sql_unidad_de_trabajo import SqlUnidadDeTrabajo
from sqlalchemy.orm import sessionmaker

from tests.api.conftest import ID_CONDUCTOR, ID_OPERADOR


def test_dependencia_construye_la_unidad_sql_real(monkeypatch):
    fabrica = sessionmaker()
    monkeypatch.setattr(dependencias, "_fabrica_de_sesiones", lambda: fabrica)
    unidad = next(dependencias.obtener_unidad_de_trabajo())
    assert isinstance(unidad, SqlUnidadDeTrabajo)
    with unidad:
        assert unidad._sesion.bind is None


def test_jwks_usa_la_url_interna(monkeypatch):
    monkeypatch.setenv("KEYCLOAK_PUBLIC_URL", "http://localhost:8081")
    settings = Settings(
        KEYCLOAK_URL="http://keycloak:8080",
        KEYCLOAK_REALM="m3",
        DATABASE_URL="test",
        RATE_LIMIT_HMAC_SECRET="test-hmac-secret-shared-by-all-api-tests",
    )
    cliente = obtener_cliente_jwks(settings)
    assert cliente.uri == "http://keycloak:8080/realms/m3/protocol/openid-connect/certs"


def test_respuesta_conserva_el_id_del_evento_persistido():
    from datetime import UTC, datetime

    from app.api.esquemas.habilitacion import eventos_conductor_desde_dominio
    from app.aplicacion.casos_de_uso.resultados import HabilitacionEventos
    from app.dominio.habilitacion import (
        AccionHabilitacion,
        EstadoHabilitacion,
        EventoHabilitacion,
    )

    id_evento = uuid4()
    evento = EventoHabilitacion(
        id=id_evento,
        accion=AccionHabilitacion.ALTA,
        estado_anterior=None,
        estado_nuevo=EstadoHabilitacion.PENDIENTE,
        motivo="Alta",
        id_operador=ID_OPERADOR,
        fecha=datetime.now(UTC),
    )
    resultado = HabilitacionEventos(
        id_conductor=ID_CONDUCTOR, estado=EstadoHabilitacion.PENDIENTE, eventos=[evento]
    )

    assert eventos_conductor_desde_dominio(resultado).eventos[0].id == id_evento
