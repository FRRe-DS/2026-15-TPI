"""Al pasar a OCUPADO el conductor queda con el destino de la última oferta que recibió.

M3 no registra qué oferta aceptó el conductor en M5, así que toma la más reciente. El destino
solo guía la ubicación simulada: se fija al entrar en OCUPADO y se borra al salir.
"""

from datetime import UTC, datetime, timedelta
from uuid import uuid4

import pytest
from app.aplicacion.casos_de_uso.actualizar_estado_conductor import ActualizarEstadoConductor
from app.dominio.conductor import EstadoConductor
from app.dominio.solicitud import Solicitud
from app.dominio.vehiculo import TipoVehiculo

from tests.unitarios.aplicacion.test_actualizar_estado_conductor import (
    LATITUD_SIMULADA,
    LONGITUD_SIMULADA,
    sembrar_conductor_con_vehiculo_activo,
)
from tests.unitarios.fakes.reloj_fijo import RelojFijo
from tests.unitarios.fakes.repositorios_en_memoria import UnidadDeTrabajoEnMemoria

AHORA = datetime(2026, 12, 1, 15, 4, 5, tzinfo=UTC)
DISPONIBLE = EstadoConductor.DISPONIBLE
OCUPADO = EstadoConductor.OCUPADO


@pytest.fixture
def uow() -> UnidadDeTrabajoEnMemoria:
    return UnidadDeTrabajoEnMemoria()


@pytest.fixture
def actualizar(uow) -> ActualizarEstadoConductor:
    return ActualizarEstadoConductor(
        uow,
        RelojFijo(AHORA),
        latitud_simulada=LATITUD_SIMULADA,
        longitud_simulada=LONGITUD_SIMULADA,
    )


def _recibir_oferta(uow, id_conductor, *, destino: tuple[float, float]) -> None:
    uow.solicitudes.guardar(
        Solicitud(
            solicitud_id=uuid4(),
            id_conductor=id_conductor,
            tipo_vehiculo=TipoVehiculo.AUTO,
            origen_latitud=-27.45,
            origen_longitud=-58.98,
            destino_latitud=destino[0],
            destino_longitud=destino[1],
            vence_en=AHORA + timedelta(minutes=5),
        )
    )
    uow.commit()


def _conductor(uow, id_conductor):
    return uow.conductores.obtener(id_conductor)


def test_al_pasar_a_ocupado_toma_el_destino_de_la_ultima_oferta(uow, actualizar) -> None:
    conductor, _ = sembrar_conductor_con_vehiculo_activo(uow, estado=DISPONIBLE)
    _recibir_oferta(uow, conductor.id, destino=(-27.40, -58.90))
    _recibir_oferta(uow, conductor.id, destino=(-27.50, -58.95))

    actualizar.ejecutar(id_conductor=conductor.id, estado=OCUPADO)

    guardado = _conductor(uow, conductor.id)
    assert (guardado.destino_latitud, guardado.destino_longitud) == (-27.50, -58.95)


def test_sin_ofertas_queda_ocupado_sin_destino(uow, actualizar) -> None:
    conductor, _ = sembrar_conductor_con_vehiculo_activo(uow, estado=DISPONIBLE)

    actualizar.ejecutar(id_conductor=conductor.id, estado=OCUPADO)

    guardado = _conductor(uow, conductor.id)
    assert guardado.estado is OCUPADO
    assert (guardado.destino_latitud, guardado.destino_longitud) == (None, None)


def test_repetir_ocupado_no_cambia_el_destino_aunque_haya_una_oferta_nueva(uow, actualizar) -> None:
    conductor, _ = sembrar_conductor_con_vehiculo_activo(uow, estado=DISPONIBLE)
    _recibir_oferta(uow, conductor.id, destino=(-27.40, -58.90))
    actualizar.ejecutar(id_conductor=conductor.id, estado=OCUPADO)
    _recibir_oferta(uow, conductor.id, destino=(-27.50, -58.95))

    actualizar.ejecutar(id_conductor=conductor.id, estado=OCUPADO)

    guardado = _conductor(uow, conductor.id)
    assert (guardado.destino_latitud, guardado.destino_longitud) == (-27.40, -58.90)


@pytest.mark.parametrize(
    "estado", [DISPONIBLE, EstadoConductor.CONECTADO, EstadoConductor.DESCONECTADO]
)
def test_al_salir_de_ocupado_borra_el_destino(uow, actualizar, estado) -> None:
    conductor, _ = sembrar_conductor_con_vehiculo_activo(uow, estado=DISPONIBLE)
    _recibir_oferta(uow, conductor.id, destino=(-27.40, -58.90))
    actualizar.ejecutar(id_conductor=conductor.id, estado=OCUPADO)

    actualizar.ejecutar(id_conductor=conductor.id, estado=estado)

    guardado = _conductor(uow, conductor.id)
    assert (guardado.destino_latitud, guardado.destino_longitud) == (None, None)


def _recibir_oferta_que_vence(uow, id_conductor, *, vence_en: datetime) -> None:
    uow.solicitudes.guardar(
        Solicitud(
            solicitud_id=uuid4(),
            id_conductor=id_conductor,
            tipo_vehiculo=TipoVehiculo.AUTO,
            origen_latitud=-27.45,
            origen_longitud=-58.98,
            destino_latitud=-27.40,
            destino_longitud=-58.90,
            vence_en=vence_en,
        )
    )
    uow.commit()


def test_una_oferta_de_hace_mucho_no_sirve_de_destino(uow, actualizar) -> None:
    # Si la oferta de este viaje no llegó a M3, la última que hay puede ser de ayer.
    conductor, _ = sembrar_conductor_con_vehiculo_activo(uow, estado=DISPONIBLE)
    _recibir_oferta_que_vence(uow, conductor.id, vence_en=AHORA - timedelta(hours=1))

    actualizar.ejecutar(id_conductor=conductor.id, estado=OCUPADO)

    guardado = _conductor(uow, conductor.id)
    assert guardado.estado is OCUPADO
    assert (guardado.destino_latitud, guardado.destino_longitud) == (None, None)


def test_una_oferta_que_vencio_hace_poco_si_sirve_de_destino(uow, actualizar) -> None:
    # El conductor acepta antes de que venza y el PATCH a OCUPADO llega enseguida, pero puede
    # llegar unos minutos después del vencimiento.
    conductor, _ = sembrar_conductor_con_vehiculo_activo(uow, estado=DISPONIBLE)
    _recibir_oferta_que_vence(uow, conductor.id, vence_en=AHORA - timedelta(minutes=5))

    actualizar.ejecutar(id_conductor=conductor.id, estado=OCUPADO)

    guardado = _conductor(uow, conductor.id)
    assert (guardado.destino_latitud, guardado.destino_longitud) == (-27.40, -58.90)
