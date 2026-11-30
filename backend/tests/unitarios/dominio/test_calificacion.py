"""Calificaciones del conductor y del cliente (contrato 3.0.0)."""

from uuid import uuid4

import pytest
from app.dominio.calificacion import (
    Calificacion,
    CalificacionCliente,
    validar_comentario,
    validar_puntaje,
)
from app.dominio.errores import DatosInvalidos


@pytest.mark.parametrize("puntaje", [1, 2, 3, 4, 5])
def test_validar_puntaje_acepta_de_1_a_5(puntaje):
    validar_puntaje(puntaje)


@pytest.mark.parametrize("puntaje", [0, 6, -1, True, 4.0, "4", None])
def test_validar_puntaje_rechaza_lo_que_no_es_un_entero_de_1_a_5(puntaje):
    with pytest.raises(DatosInvalidos):
        validar_puntaje(puntaje)


def test_validar_comentario_acepta_vacio_nulo_y_hasta_500_caracteres():
    validar_comentario(None)
    validar_comentario("")
    validar_comentario("a" * 500)


def test_validar_comentario_rechaza_mas_de_500_caracteres():
    with pytest.raises(DatosInvalidos):
        validar_comentario("a" * 501)


def test_calificacion_mismos_datos_compara_conductor_y_puntaje():
    conductor, viaje = uuid4(), uuid4()
    base = Calificacion(id_conductor=conductor, id_viaje=viaje, puntaje=5)

    assert base.mismos_datos(Calificacion(id_conductor=conductor, id_viaje=viaje, puntaje=5))
    assert not base.mismos_datos(Calificacion(id_conductor=conductor, id_viaje=viaje, puntaje=4))
    assert not base.mismos_datos(Calificacion(id_conductor=uuid4(), id_viaje=viaje, puntaje=5))


def test_calificacion_cliente_mismos_datos_compara_cliente_puntaje_y_comentario():
    conductor, viaje, cliente = uuid4(), uuid4(), uuid4()

    def crear(**cambios):
        valores = {
            "id_conductor": conductor,
            "id_viaje": viaje,
            "id_cliente": cliente,
            "puntaje_cli": 4,
            "comentario_cli": "Puntual",
        }
        valores.update(cambios)
        return CalificacionCliente(**valores)

    assert crear().mismos_datos(crear())
    assert not crear().mismos_datos(crear(puntaje_cli=3))
    assert not crear().mismos_datos(crear(comentario_cli="Otro"))
    assert not crear().mismos_datos(crear(comentario_cli=None))
    assert not crear().mismos_datos(crear(id_cliente=uuid4()))
