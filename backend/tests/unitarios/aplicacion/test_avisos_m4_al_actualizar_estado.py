"""PATCH /conductores/{id}/estado deja en el outbox los avisos que M4 necesita.

El aviso se guarda en la misma transacción que el cambio: si el cambio falla no hay aviso, y
si se confirma el aviso queda pendiente aunque M4 esté caído.
"""

from datetime import UTC, datetime, timedelta

import pytest
from app.aplicacion.casos_de_uso.actualizar_estado_conductor import ActualizarEstadoConductor
from app.dominio.aviso_m4 import EstadoAviso, TipoAviso
from app.dominio.conductor import EstadoConductor
from app.dominio.errores import ConductorNoHabilitado

from tests.unitarios.aplicacion.test_actualizar_estado_conductor import (
    LATITUD_PEDIDA,
    LATITUD_SIMULADA,
    LONGITUD_PEDIDA,
    LONGITUD_SIMULADA,
    sembrar_conductor,
    sembrar_conductor_con_vehiculo_activo,
)
from tests.unitarios.fakes.reloj_fijo import RelojFijo
from tests.unitarios.fakes.repositorios_en_memoria import UnidadDeTrabajoEnMemoria

AHORA = datetime(2026, 12, 1, 15, 4, 5, 123456, tzinfo=UTC)
DESCONECTADO = EstadoConductor.DESCONECTADO
CONECTADO = EstadoConductor.CONECTADO
DISPONIBLE = EstadoConductor.DISPONIBLE
OCUPADO = EstadoConductor.OCUPADO


@pytest.fixture
def uow() -> UnidadDeTrabajoEnMemoria:
    return UnidadDeTrabajoEnMemoria()


@pytest.fixture
def reloj() -> RelojFijo:
    return RelojFijo(AHORA)


def _caso(uow, reloj, *, avisar_a_m4: bool = True) -> ActualizarEstadoConductor:
    return ActualizarEstadoConductor(
        uow,
        reloj,
        latitud_simulada=LATITUD_SIMULADA,
        longitud_simulada=LONGITUD_SIMULADA,
        avisar_a_m4=avisar_a_m4,
    )


@pytest.fixture
def actualizar(uow, reloj) -> ActualizarEstadoConductor:
    return _caso(uow, reloj)


def _avisos(uow, id_conductor):
    return [(a.tipo, a.contenido) for a in uow.avisos_m4.listar_por_conductor(id_conductor)]


def test_conectarse_avisa_el_estado_y_la_ubicacion_asignada(uow, actualizar) -> None:
    conductor = sembrar_conductor(uow, estado=DESCONECTADO)

    actualizar.ejecutar(id_conductor=conductor.id, estado=CONECTADO)

    assert _avisos(uow, conductor.id) == [
        (TipoAviso.ESTADO_OPERATIVO, {"connected": True, "available": False}),
        (
            TipoAviso.UBICACION,
            {
                "latitud": LATITUD_SIMULADA,
                "longitud": LONGITUD_SIMULADA,
                "timestamp_ubicacion": "2026-12-01T15:04:05.123456Z",
            },
        ),
    ]


def test_reconectarse_sin_coordenadas_avisa_la_ubicacion_renovada(uow, actualizar) -> None:
    conductor = sembrar_conductor(
        uow,
        estado=DESCONECTADO,
        latitud=-27.40,
        longitud=-58.90,
        fecha_act_ubic=AHORA - timedelta(hours=1),
    )

    actualizar.ejecutar(id_conductor=conductor.id, estado=CONECTADO)

    assert _avisos(uow, conductor.id)[-1] == (
        TipoAviso.UBICACION,
        {
            "latitud": -27.40,
            "longitud": -58.90,
            "timestamp_ubicacion": "2026-12-01T15:04:05.123456Z",
        },
    )


def test_el_aviso_de_estado_lleva_el_instante_del_cambio(uow, actualizar) -> None:
    conductor = sembrar_conductor(uow, estado=DESCONECTADO)

    actualizar.ejecutar(id_conductor=conductor.id, estado=CONECTADO)

    [aviso, *_] = uow.avisos_m4.listar_por_conductor(conductor.id)
    assert aviso.ocurrido_en == AHORA
    assert aviso.estado is EstadoAviso.PENDIENTE
    assert aviso.proximo_intento == AHORA


def test_pasar_a_disponible_avisa_connected_y_available(uow, actualizar) -> None:
    conductor, _ = sembrar_conductor_con_vehiculo_activo(uow, CONECTADO)

    actualizar.ejecutar(id_conductor=conductor.id, estado=DISPONIBLE)

    assert _avisos(uow, conductor.id) == [
        (TipoAviso.ESTADO_OPERATIVO, {"connected": True, "available": True}),
    ]


def test_pasar_a_ocupado_avisa_conectado_y_no_disponible(uow, actualizar) -> None:
    conductor, _ = sembrar_conductor_con_vehiculo_activo(uow, DISPONIBLE)

    actualizar.ejecutar(id_conductor=conductor.id, estado=OCUPADO)

    assert _avisos(uow, conductor.id) == [
        (TipoAviso.ESTADO_OPERATIVO, {"connected": True, "available": False}),
    ]


def test_desconectarse_avisa_solo_el_estado(uow, actualizar) -> None:
    conductor, _ = sembrar_conductor_con_vehiculo_activo(uow, DISPONIBLE)

    actualizar.ejecutar(id_conductor=conductor.id, estado=DESCONECTADO)

    assert _avisos(uow, conductor.id) == [
        (TipoAviso.ESTADO_OPERATIVO, {"connected": False, "available": False}),
    ]


def test_informar_solo_coordenadas_avisa_solo_la_ubicacion(uow, actualizar) -> None:
    conductor, _ = sembrar_conductor_con_vehiculo_activo(uow, CONECTADO)

    actualizar.ejecutar(id_conductor=conductor.id, latitud=LATITUD_PEDIDA, longitud=LONGITUD_PEDIDA)

    assert _avisos(uow, conductor.id) == [
        (
            TipoAviso.UBICACION,
            {
                "latitud": LATITUD_PEDIDA,
                "longitud": LONGITUD_PEDIDA,
                "timestamp_ubicacion": "2026-12-01T15:04:05.123456Z",
            },
        ),
    ]


def test_repetir_el_mismo_estado_no_avisa(uow, actualizar) -> None:
    conductor, _ = sembrar_conductor_con_vehiculo_activo(uow, CONECTADO)

    actualizar.ejecutar(id_conductor=conductor.id, estado=CONECTADO)

    assert uow.avisos_m4.listar_por_conductor(conductor.id) == []


def test_un_cambio_rechazado_no_deja_avisos(uow, actualizar) -> None:
    conductor = sembrar_conductor(uow, estado=CONECTADO)

    with pytest.raises(ConductorNoHabilitado):
        actualizar.ejecutar(id_conductor=conductor.id, estado=DISPONIBLE)

    assert uow.avisos_m4.listar_por_conductor(conductor.id) == []


def test_si_m4_esta_caido_solo_queda_pendiente_el_ultimo_cambio(uow, actualizar) -> None:
    conductor, _ = sembrar_conductor_con_vehiculo_activo(uow, CONECTADO)

    actualizar.ejecutar(id_conductor=conductor.id, estado=DISPONIBLE)
    actualizar.ejecutar(id_conductor=conductor.id, estado=OCUPADO)
    actualizar.ejecutar(id_conductor=conductor.id, estado=CONECTADO)

    assert _avisos(uow, conductor.id) == [
        (TipoAviso.ESTADO_OPERATIVO, {"connected": True, "available": False}),
    ]


def test_sin_integracion_con_m4_no_se_encola_nada(uow, reloj) -> None:
    conductor = sembrar_conductor(uow, estado=DESCONECTADO)

    _caso(uow, reloj, avisar_a_m4=False).ejecutar(id_conductor=conductor.id, estado=CONECTADO)

    assert uow.avisos_m4.listar_por_conductor(conductor.id) == []
