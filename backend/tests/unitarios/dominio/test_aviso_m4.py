"""Avisos de M3 a M4: contenido de cada aviso y reglas de reintento."""

from datetime import UTC, datetime, timedelta

import pytest
from app.dominio.aviso_m4 import (
    ESPERAS_ENTRE_REINTENTOS,
    EstadoAviso,
    TipoAviso,
    aviso_de_estado_operativo,
    aviso_de_ubicacion,
)
from app.dominio.conductor import Conductor, EstadoConductor

from tests.ids import uid

AHORA = datetime(2026, 12, 1, 15, 4, 5, 123456, tzinfo=UTC)


def _conductor(estado: EstadoConductor) -> Conductor:
    conductor = Conductor(
        dni="30123456",
        nombre="Ana",
        apellido="Gomez",
        telefono="+5491100000000",
        email="ana@example.com",
        estado=estado,
        id=uid(1),
    )
    conductor.fijar_ubicacion(-27.4511, -58.9867, AHORA)
    return conductor


def _aviso_pendiente():
    return aviso_de_estado_operativo(_conductor(EstadoConductor.CONECTADO), AHORA)


@pytest.mark.parametrize(
    ("estado", "conectado", "disponible"),
    [
        (EstadoConductor.DESCONECTADO, False, False),
        (EstadoConductor.CONECTADO, True, False),
        (EstadoConductor.DISPONIBLE, True, True),
        (EstadoConductor.OCUPADO, True, False),
    ],
)
def test_el_aviso_de_estado_traduce_el_estado_a_connected_y_available(
    estado: EstadoConductor, conectado: bool, disponible: bool
) -> None:
    aviso = aviso_de_estado_operativo(_conductor(estado), AHORA)

    assert aviso.tipo is TipoAviso.ESTADO_OPERATIVO
    assert aviso.id_conductor == uid(1)
    assert aviso.contenido == {"connected": conectado, "available": disponible}
    assert aviso.ocurrido_en == AHORA
    assert aviso.estado is EstadoAviso.PENDIENTE
    assert aviso.intentos == 0
    assert aviso.proximo_intento == AHORA


def test_el_aviso_de_ubicacion_lleva_las_coordenadas_y_el_instante_de_la_posicion() -> None:
    aviso = aviso_de_ubicacion(_conductor(EstadoConductor.CONECTADO))

    assert aviso.tipo is TipoAviso.UBICACION
    assert aviso.contenido == {
        "latitud": -27.4511,
        "longitud": -58.9867,
        "timestamp_ubicacion": "2026-12-01T15:04:05.123456Z",
    }
    assert aviso.ocurrido_en == AHORA


def test_no_hay_aviso_de_ubicacion_si_el_conductor_no_tiene() -> None:
    conductor = _conductor(EstadoConductor.CONECTADO)
    conductor.latitud = conductor.longitud = conductor.fecha_act_ubic = None

    with pytest.raises(ValueError, match="ubicación"):
        aviso_de_ubicacion(conductor)


def test_cada_aviso_nuevo_tiene_su_propio_id_de_evento() -> None:
    assert _aviso_pendiente().id_evento != _aviso_pendiente().id_evento


def test_las_esperas_entre_reintentos_son_dos_cuatro_ocho_dieciseis_y_treinta_y_dos() -> None:
    assert ESPERAS_ENTRE_REINTENTOS == (2, 4, 8, 16, 32)


def test_cada_fallo_reprograma_con_la_espera_siguiente() -> None:
    aviso = _aviso_pendiente()
    ahora = AHORA

    for espera in ESPERAS_ENTRE_REINTENTOS:
        aviso.registrar_fallo("M4 no disponible", ahora)

        assert aviso.estado is EstadoAviso.PENDIENTE
        assert aviso.proximo_intento == ahora + timedelta(seconds=espera)
        assert aviso.ultimo_error == "M4 no disponible"
        ahora = aviso.proximo_intento

    assert aviso.intentos == len(ESPERAS_ENTRE_REINTENTOS)


def test_el_sexto_fallo_deja_el_aviso_fallido() -> None:
    aviso = _aviso_pendiente()

    for _ in range(len(ESPERAS_ENTRE_REINTENTOS) + 1):
        aviso.registrar_fallo("timeout", AHORA)

    assert aviso.estado is EstadoAviso.FALLIDO
    assert aviso.ultimo_error == "timeout"


def test_entregado_descartado_y_rechazado_cierran_el_aviso() -> None:
    entregado, descartado, rechazado = _aviso_pendiente(), _aviso_pendiente(), _aviso_pendiente()

    entregado.marcar_entregado()
    descartado.descartar("M4 ya tiene un estado más nuevo")
    rechazado.rechazar("422: campo inválido")

    assert entregado.estado is EstadoAviso.ENVIADO
    assert descartado.estado is EstadoAviso.DESCARTADO
    assert descartado.ultimo_error == "M4 ya tiene un estado más nuevo"
    assert rechazado.estado is EstadoAviso.FALLIDO
    assert rechazado.ultimo_error == "422: campo inválido"


def test_un_aviso_cerrado_no_se_puede_volver_a_resolver() -> None:
    aviso = _aviso_pendiente()
    aviso.marcar_entregado()

    with pytest.raises(ValueError, match="pendiente"):
        aviso.registrar_fallo("tarde", AHORA)
