"""Caso de uso `CalificarCliente` (POST /calificaciones-cliente, contrato 3.0.0)."""

from datetime import UTC, datetime
from uuid import uuid4

import pytest
from app.aplicacion.casos_de_uso.calificar_cliente import CalificarCliente
from app.dominio.conductor import Conductor
from app.dominio.errores import CalificacionDuplicada, DatosInvalidos, NoEncontrado

from tests.unitarios.fakes.reloj_fijo import RelojFijo
from tests.unitarios.fakes.repositorios_en_memoria import UnidadDeTrabajoEnMemoria

AHORA = datetime(2026, 11, 20, 22, 12, tzinfo=UTC)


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
            suma_puntajes=10,
            cantidad_calificaciones=2,
        )
    )
    unidad.commit()
    return unidad


@pytest.fixture
def caso(uow):
    return CalificarCliente(uow, RelojFijo(AHORA))


def datos(uow, **cambios):
    valores = {
        "id_conductor": uow.conductores.listar()[0].id,
        "id_viaje": uuid4(),
        "id_cliente": uuid4(),
        "puntaje_cli": 4,
        "comentario_cli": "Puntual y amable.",
    }
    valores.update(cambios)
    return valores


def test_guarda_la_calificacion_sin_tocar_el_promedio(caso, uow):
    resultado = caso.ejecutar(**datos(uow))

    assert resultado.id is not None
    assert resultado.fecha == AHORA
    assert (
        uow.calificaciones.obtener_cliente(resultado.id_conductor, resultado.id_viaje) == resultado
    )
    conductor = uow.conductores.listar()[0]
    assert conductor.suma_puntajes == 10
    assert conductor.cantidad_calificaciones == 2


def test_reenvio_identico_devuelve_la_calificacion_existente(caso, uow):
    argumentos = datos(uow)
    primera = caso.ejecutar(**argumentos)
    segunda = caso.ejecutar(**argumentos)

    assert segunda == primera


def test_reenvio_con_otro_comentario_falla(caso, uow):
    argumentos = datos(uow)
    caso.ejecutar(**argumentos)

    with pytest.raises(CalificacionDuplicada):
        caso.ejecutar(**datos(uow, id_viaje=argumentos["id_viaje"], comentario_cli="Otro"))


def test_exige_que_el_conductor_exista(caso, uow):
    with pytest.raises(NoEncontrado):
        caso.ejecutar(**datos(uow, id_conductor=uuid4()))


@pytest.mark.parametrize("puntaje_cli", [0, 6, -1, "4", True])
def test_rechaza_puntajes_fuera_del_rango(caso, uow, puntaje_cli):
    with pytest.raises(DatosInvalidos):
        caso.ejecutar(**datos(uow, puntaje_cli=puntaje_cli))


def test_rechaza_comentarios_de_mas_de_500_caracteres(caso, uow):
    with pytest.raises(DatosInvalidos):
        caso.ejecutar(**datos(uow, comentario_cli="x" * 501))


def test_acepta_un_comentario_de_500_caracteres(caso, uow):
    resultado = caso.ejecutar(**datos(uow, comentario_cli="x" * 500))

    assert resultado.comentario_cli == "x" * 500


def test_bloquea_al_conductor_antes_de_guardar_para_serializar_reenvios(caso, uow, monkeypatch):
    bloqueados = []
    original = uow.bloquear_conductor

    def bloquear(id_conductor):
        bloqueados.append(id_conductor)
        return original(id_conductor)

    monkeypatch.setattr(uow, "bloquear_conductor", bloquear)
    argumentos = datos(uow)

    caso.ejecutar(**argumentos)

    assert bloqueados == [argumentos["id_conductor"]]


def test_reenvio_con_otro_puntaje_falla(caso, uow):
    argumentos = datos(uow)
    caso.ejecutar(**argumentos)

    with pytest.raises(CalificacionDuplicada):
        caso.ejecutar(**datos(uow, id_viaje=argumentos["id_viaje"], puntaje_cli=1))
