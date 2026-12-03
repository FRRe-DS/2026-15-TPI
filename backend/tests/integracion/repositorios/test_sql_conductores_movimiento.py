"""El repositorio SQL elige a los conductores a mover y bloquea cada fila que toma.

`bloquear_para_mover` devuelve los conectados, disponibles u ocupados con ubicación vencida; una
fila que otra transacción ya bloqueó se saltea, así dos instancias no mueven al mismo conductor.
"""

from datetime import UTC, datetime, timedelta

import pytest
from app.dominio.conductor import Conductor, EstadoConductor
from app.infraestructura.db.modelos import Conductor as ConductorOrm
from app.infraestructura.repositorios.sql_conductores import SqlRepositorioConductores

pytestmark = pytest.mark.integration

AHORA = datetime(2026, 12, 1, 15, 4, 5, tzinfo=UTC)
INTERVALO = timedelta(seconds=5)


def _sembrar(sesion, dni, *, estado="DISPONIBLE", hace=INTERVALO, con_ubicacion=True, **extra):
    fila = ConductorOrm(
        dni=dni,
        nombre="Ana",
        apellido="Perez",
        telefono="+54 379 4000000",
        email="ana@example.com",
        estado=estado,
        latitud=-27.45 if con_ubicacion else None,
        longitud=-58.98 if con_ubicacion else None,
        fecha_act_ubic=AHORA - hace if con_ubicacion else None,
        **extra,
    )
    sesion.add(fila)
    sesion.flush()
    return fila.id_conductor


def _bloquear(sesion, limite=10) -> list[Conductor]:
    return SqlRepositorioConductores(sesion).bloquear_para_mover(
        ahora=AHORA, intervalo=INTERVALO, limite=limite
    )


def test_devuelve_solo_a_los_conectados_con_ubicacion_vencida(sesion_bd) -> None:
    for estado, dni in (("CONECTADO", "30000001"), ("DISPONIBLE", "30000002")):
        _sembrar(sesion_bd, dni, estado=estado)
    ocupado = _sembrar(sesion_bd, "30000003", estado="OCUPADO")
    _sembrar(sesion_bd, "30000004", estado="DESCONECTADO")
    _sembrar(sesion_bd, "30000005", hace=timedelta(seconds=4))
    _sembrar(sesion_bd, "30000006", con_ubicacion=False)

    elegidos = _bloquear(sesion_bd)

    assert sorted(c.dni for c in elegidos) == ["30000001", "30000002", "30000003"]
    assert ocupado in {c.id for c in elegidos}


def test_ordena_por_los_mas_atrasados_y_respeta_el_limite(sesion_bd) -> None:
    _sembrar(sesion_bd, "30000001", hace=timedelta(seconds=10))
    _sembrar(sesion_bd, "30000002", hace=timedelta(seconds=60))
    _sembrar(sesion_bd, "30000003", hace=timedelta(seconds=30))

    elegidos = _bloquear(sesion_bd, limite=2)

    assert [c.dni for c in elegidos] == ["30000002", "30000003"]


def test_dos_instancias_no_mueven_al_mismo_conductor(fabrica_sesiones, sesion_bd) -> None:
    _sembrar(sesion_bd, "30000001")
    _sembrar(sesion_bd, "30000002")
    sesion_bd.commit()

    with fabrica_sesiones() as primera, fabrica_sesiones() as segunda:
        de_la_primera = _bloquear(primera, limite=1)
        # La primera instancia no confirmó: su fila sigue bloqueada para la segunda.
        de_la_segunda = _bloquear(segunda)
        primera.commit()
        segunda.commit()

    assert len(de_la_primera) == 1
    assert len(de_la_segunda) == 1
    assert de_la_primera[0].id != de_la_segunda[0].id


def test_guarda_y_lee_el_destino_del_conductor(sesion_bd) -> None:
    id_conductor = _sembrar(sesion_bd, "30000001", estado="OCUPADO")
    repositorio = SqlRepositorioConductores(sesion_bd)
    conductor = repositorio.obtener(id_conductor)
    assert (conductor.destino_latitud, conductor.destino_longitud) == (None, None)

    conductor.fijar_destino(-27.40, -58.90)
    repositorio.guardar(conductor)
    sesion_bd.expire_all()

    leido = repositorio.obtener(id_conductor)
    assert (leido.destino_latitud, leido.destino_longitud) == (-27.40, -58.90)
    assert leido.estado is EstadoConductor.OCUPADO
