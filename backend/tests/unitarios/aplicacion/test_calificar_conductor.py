"""Caso de uso `CalificarConductor` (POST /calificaciones, contrato 3.0.0)."""

from datetime import UTC, datetime
from uuid import uuid4

import pytest
from app.aplicacion.casos_de_uso.calificar_conductor import CalificarConductor
from app.dominio.conductor import Conductor
from app.dominio.errores import CalificacionDuplicada, DatosInvalidos, NoEncontrado

from tests.unitarios.fakes.reloj_fijo import RelojFijo
from tests.unitarios.fakes.repositorios_en_memoria import UnidadDeTrabajoEnMemoria

AHORA = datetime(2026, 11, 20, 22, 10, tzinfo=UTC)


@pytest.fixture
def uow():
    unidad = UnidadDeTrabajoEnMemoria()
    unidad.conductores.guardar(
        Conductor(
            id=uuid4(),
            dni="30123456",
            nombre="Ana",
            apellido="Perez",
            telefono="3415550001",
            email="ana@example.com",
        )
    )
    unidad.commit()
    return unidad


@pytest.fixture
def caso(uow):
    return CalificarConductor(uow, RelojFijo(AHORA))


def conductor_de(uow):
    return uow.conductores.listar()[0]


def datos(uow, **cambios):
    valores = {
        "id_conductor": conductor_de(uow).id,
        "id_viaje": uuid4(),
        "puntaje": 5,
    }
    valores.update(cambios)
    return valores


def test_guarda_la_calificacion_y_actualiza_los_totales(caso, uow):
    resultado = caso.ejecutar(**datos(uow))

    assert resultado.id is not None
    assert resultado.fecha == AHORA
    assert uow.calificaciones.obtener_por_viaje(resultado.id_viaje) == resultado
    conductor = conductor_de(uow)
    assert conductor.suma_puntajes == 5
    assert conductor.cantidad_calificaciones == 1


def test_reenvio_identico_devuelve_la_calificacion_existente(caso, uow):
    argumentos = datos(uow)
    primera = caso.ejecutar(**argumentos)
    segunda = caso.ejecutar(**argumentos)

    assert segunda == primera
    assert conductor_de(uow).suma_puntajes == 5
    assert conductor_de(uow).cantidad_calificaciones == 1


def test_reenvio_con_otro_puntaje_falla_sin_modificar_totales(caso, uow):
    argumentos = datos(uow)
    caso.ejecutar(**argumentos)

    with pytest.raises(CalificacionDuplicada):
        caso.ejecutar(**datos(uow, id_viaje=argumentos["id_viaje"], puntaje=3))

    assert conductor_de(uow).suma_puntajes == 5
    assert conductor_de(uow).cantidad_calificaciones == 1


def test_otro_conductor_para_el_mismo_viaje_falla(caso, uow):
    argumentos = datos(uow)
    caso.ejecutar(**argumentos)
    otro = Conductor(
        id=uuid4(),
        dni="30123457",
        nombre="Beto",
        apellido="Lopez",
        telefono="3415550002",
        email="beto@example.com",
    )
    uow.conductores.guardar(otro)
    uow.commit()

    with pytest.raises(CalificacionDuplicada):
        caso.ejecutar(**datos(uow, id_conductor=otro.id, id_viaje=argumentos["id_viaje"]))


def test_exige_que_el_conductor_exista(caso, uow):
    with pytest.raises(NoEncontrado):
        caso.ejecutar(**datos(uow, id_conductor=uuid4()))

    assert conductor_de(uow).cantidad_calificaciones == 0


@pytest.mark.parametrize("puntaje", [0, 6, -1, "5", True])
def test_rechaza_puntajes_fuera_del_rango(caso, uow, puntaje):
    with pytest.raises(DatosInvalidos):
        caso.ejecutar(**datos(uow, puntaje=puntaje))

    assert conductor_de(uow).cantidad_calificaciones == 0
