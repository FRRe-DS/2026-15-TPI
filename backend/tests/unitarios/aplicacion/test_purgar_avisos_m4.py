"""Caso de uso `purgar_avisos_m4`: borra del outbox los avisos cerrados que ya no sirven.

PurgarAvisosM4(uow, reloj, *, cada, conservar_estados, conservar_ubicaciones)
PurgarAvisosM4.ejecutar() -> int   # cantidad de avisos borrados

Los avisos de estado operativo cerrados se conservan unos días (para diagnosticar y reencolar);
los de ubicación, solo minutos: el simulador deja uno por conductor cada pocos segundos.
Una ventana pareja por tipo asegura que se borre primero lo más viejo: el reencolado de
`FALLIDO` mira cuál es el último aviso de cada conductor.
"""

from datetime import UTC, datetime, timedelta

import pytest
from app.aplicacion.casos_de_uso.purgar_avisos_m4 import PurgarAvisosM4
from app.dominio.aviso_m4 import AvisoM4, EstadoAviso, TipoAviso

from tests.ids import uid
from tests.unitarios.fakes.reloj_fijo import RelojFijo
from tests.unitarios.fakes.repositorios_en_memoria import UnidadDeTrabajoEnMemoria

AHORA = datetime(2026, 12, 1, 15, 4, 5, tzinfo=UTC)
CONSERVAR_ESTADOS = timedelta(days=7)
CONSERVAR_UBICACIONES = timedelta(minutes=10)
CADA = timedelta(minutes=5)


@pytest.fixture
def uow() -> UnidadDeTrabajoEnMemoria:
    return UnidadDeTrabajoEnMemoria()


@pytest.fixture
def reloj() -> RelojFijo:
    return RelojFijo(AHORA)


def _caso(uow, reloj) -> PurgarAvisosM4:
    return PurgarAvisosM4(
        uow,
        reloj,
        cada=CADA,
        conservar_estados=CONSERVAR_ESTADOS,
        conservar_ubicaciones=CONSERVAR_UBICACIONES,
    )


def _cerrado(uow, tipo: TipoAviso, hace: timedelta, estado: EstadoAviso) -> AvisoM4:
    ocurrido_en = AHORA - hace
    aviso = uow.avisos_m4.encolar(
        AvisoM4(
            id_conductor=uid(1),
            tipo=tipo,
            contenido={},
            ocurrido_en=ocurrido_en,
            proximo_intento=ocurrido_en,
        )
    )
    if estado is not EstadoAviso.PENDIENTE:
        aviso.estado = estado
        uow.avisos_m4.registrar_resultado(aviso)
    uow.commit()
    return aviso


def _quedan(uow) -> list[tuple[TipoAviso, EstadoAviso]]:
    return [(a.tipo, a.estado) for a in uow.avisos_m4.listar_por_conductor(uid(1))]


@pytest.mark.parametrize(
    "estado", [EstadoAviso.ENVIADO, EstadoAviso.DESCARTADO, EstadoAviso.FALLIDO]
)
def test_borra_los_avisos_de_estado_cerrados_hace_mas_de_la_ventana(uow, reloj, estado) -> None:
    _cerrado(uow, TipoAviso.ESTADO_OPERATIVO, CONSERVAR_ESTADOS + timedelta(seconds=1), estado)
    _cerrado(uow, TipoAviso.ESTADO_OPERATIVO, CONSERVAR_ESTADOS - timedelta(minutes=1), estado)

    borrados = _caso(uow, reloj).ejecutar()

    assert borrados == 1
    assert _quedan(uow) == [(TipoAviso.ESTADO_OPERATIVO, estado)]


def test_borra_las_ubicaciones_cerradas_con_su_propia_ventana_corta(uow, reloj) -> None:
    _cerrado(uow, TipoAviso.UBICACION, timedelta(minutes=11), EstadoAviso.ENVIADO)
    _cerrado(uow, TipoAviso.UBICACION, timedelta(minutes=9), EstadoAviso.ENVIADO)
    _cerrado(uow, TipoAviso.ESTADO_OPERATIVO, timedelta(minutes=11), EstadoAviso.ENVIADO)

    assert _caso(uow, reloj).ejecutar() == 1

    assert sorted(t.value for t, _ in _quedan(uow)) == ["ESTADO_OPERATIVO", "UBICACION"]


def test_nunca_borra_un_aviso_pendiente_por_viejo_que_sea(uow, reloj) -> None:
    _cerrado(uow, TipoAviso.ESTADO_OPERATIVO, timedelta(days=30), EstadoAviso.PENDIENTE)
    _cerrado(uow, TipoAviso.UBICACION, timedelta(days=30), EstadoAviso.PENDIENTE)

    assert _caso(uow, reloj).ejecutar() == 0

    assert len(_quedan(uow)) == 2


def test_corre_como_mucho_una_vez_por_intervalo(uow, reloj) -> None:
    caso = _caso(uow, reloj)
    _cerrado(uow, TipoAviso.UBICACION, timedelta(minutes=11), EstadoAviso.ENVIADO)
    assert caso.ejecutar() == 1

    _cerrado(uow, TipoAviso.UBICACION, timedelta(minutes=11), EstadoAviso.ENVIADO)
    reloj.avanzar(segundos=int(CADA.total_seconds()) - 1)
    assert caso.ejecutar() == 0

    reloj.avanzar(segundos=1)
    assert caso.ejecutar() == 1
