"""El repositorio SQL de calificaciones persiste y defiende la unicidad por viaje."""

from datetime import UTC, datetime
from uuid import uuid4

import pytest
from app.dominio.calificacion import Calificacion, CalificacionCliente
from app.dominio.errores import CalificacionDuplicada, DatosInvalidos
from app.infraestructura.db.modelos import Conductor as ConductorOrm
from app.infraestructura.repositorios.sql_calificaciones import SqlRepositorioCalificaciones

AHORA = datetime(2026, 11, 20, 22, 10, tzinfo=UTC)


@pytest.fixture
def repositorio(sesion_bd):
    return SqlRepositorioCalificaciones(sesion_bd)


def sembrar_conductor(sesion, dni="30123456"):
    fila = ConductorOrm(
        dni=dni,
        nombre="Ana",
        apellido="Perez",
        telefono="+54 379 4000000",
        email="ana@example.com",
    )
    sesion.add(fila)
    sesion.flush()
    return fila.id_conductor


def nueva_calificacion(id_conductor, id_viaje=None, puntaje=5):
    return Calificacion(
        id=uuid4(),
        id_conductor=id_conductor,
        id_viaje=id_viaje or uuid4(),
        puntaje=puntaje,
        fecha=AHORA,
    )


def nueva_calificacion_cliente(id_conductor, id_viaje=None, puntaje_cli=4):
    return CalificacionCliente(
        id=uuid4(),
        id_conductor=id_conductor,
        id_viaje=id_viaje or uuid4(),
        id_cliente=uuid4(),
        puntaje_cli=puntaje_cli,
        comentario_cli="Puntual y amable.",
        fecha=AHORA,
    )


def leer_desde_otra_sesion(fabrica_sesiones, id_viaje):
    with fabrica_sesiones() as otra_sesion:
        return SqlRepositorioCalificaciones(otra_sesion).obtener_por_viaje(id_viaje)


def test_guardar_y_obtener_persisten_todos_los_campos(repositorio, sesion_bd, fabrica_sesiones):
    id_conductor = sembrar_conductor(sesion_bd)
    calificacion = nueva_calificacion(id_conductor)

    guardada = repositorio.guardar(calificacion)
    sesion_bd.commit()

    leida = leer_desde_otra_sesion(fabrica_sesiones, guardada.id_viaje)

    assert leida == calificacion
    assert leida.id == calificacion.id
    assert leida.id_conductor == id_conductor
    assert leida.puntaje == 5
    assert leida.fecha == AHORA


def test_guardar_hace_flush_y_no_commit(repositorio, sesion_bd, fabrica_sesiones):
    id_conductor = sembrar_conductor(sesion_bd)
    calificacion = nueva_calificacion(id_conductor)

    repositorio.guardar(calificacion)

    assert leer_desde_otra_sesion(fabrica_sesiones, calificacion.id_viaje) is None


def test_guardar_exige_id_y_fecha(repositorio):
    with pytest.raises(DatosInvalidos):
        repositorio.guardar(Calificacion(id_conductor=uuid4(), id_viaje=uuid4(), puntaje=5))


def test_un_viaje_solo_puede_calificarse_una_vez(repositorio, sesion_bd):
    id_conductor = sembrar_conductor(sesion_bd)
    id_viaje = uuid4()
    repositorio.guardar(nueva_calificacion(id_conductor, id_viaje))

    with pytest.raises(CalificacionDuplicada):
        repositorio.guardar(nueva_calificacion(id_conductor, id_viaje, puntaje=2))


def test_guardar_y_obtener_calificacion_cliente(repositorio, sesion_bd):
    id_conductor = sembrar_conductor(sesion_bd)
    calificacion = nueva_calificacion_cliente(id_conductor)
    repositorio.guardar_cliente(calificacion)
    sesion_bd.commit()
    sesion_bd.expire_all()

    leida = repositorio.obtener_cliente(id_conductor, calificacion.id_viaje)

    assert leida == calificacion


def test_obtener_cliente_es_por_conductor_y_viaje(repositorio, sesion_bd):
    id_conductor = sembrar_conductor(sesion_bd)
    otro_conductor = sembrar_conductor(sesion_bd, dni="30123457")
    calificacion = nueva_calificacion_cliente(id_conductor)
    repositorio.guardar_cliente(calificacion)

    assert repositorio.obtener_cliente(otro_conductor, calificacion.id_viaje) is None
    assert repositorio.obtener_cliente(id_conductor, uuid4()) is None


def test_un_conductor_solo_califica_una_vez_al_cliente_por_viaje(repositorio, sesion_bd):
    id_conductor = sembrar_conductor(sesion_bd)
    id_viaje = uuid4()
    repositorio.guardar_cliente(nueva_calificacion_cliente(id_conductor, id_viaje))

    with pytest.raises(CalificacionDuplicada):
        repositorio.guardar_cliente(
            nueva_calificacion_cliente(id_conductor, id_viaje, puntaje_cli=1)
        )
