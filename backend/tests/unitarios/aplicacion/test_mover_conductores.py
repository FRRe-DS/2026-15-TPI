"""La ubicación simulada de los conductores conectados se mueve cada pocos segundos.

MoverConductores(uow, reloj, azar, *, intervalo, velocidad_merodeo_kmh, velocidad_viaje_kmh,
                 avisar_a_m4, tamano_lote).ejecutar() -> cantidad de conductores movidos

Un conductor conectado, disponible u ocupado, con ubicación y sin actualizarla desde hace un
intervalo, avanza un paso: merodea si no tiene destino y va hacia él si está ocupado y lo tiene.
"""

from datetime import UTC, datetime, timedelta

import pytest
from app.aplicacion.casos_de_uso.mover_conductores import MoverConductores
from app.dominio.aviso_m4 import EstadoAviso, TipoAviso
from app.dominio.conductor import EstadoConductor
from app.dominio.movimiento import Punto, distancia_metros

from tests.unitarios.aplicacion.test_actualizar_estado_conductor import sembrar_conductor
from tests.unitarios.fakes.reloj_fijo import RelojFijo
from tests.unitarios.fakes.repositorios_en_memoria import UnidadDeTrabajoEnMemoria

AHORA = datetime(2026, 12, 1, 15, 4, 5, tzinfo=UTC)
INTERVALO = timedelta(seconds=5)
CENTRO = Punto(-27.4511, -58.9867)
PASO_DE_MERODEO = 15 / 3.6 * 5  # 15 km/h durante 5 s
PASO_DE_VIAJE = 50 / 3.6 * 5  # 50 km/h durante 5 s
CONECTADO = EstadoConductor.CONECTADO
DISPONIBLE = EstadoConductor.DISPONIBLE
OCUPADO = EstadoConductor.OCUPADO
DESCONECTADO = EstadoConductor.DESCONECTADO


class AzarFijo:
    def uniform(self, minimo: float, maximo: float) -> float:
        return 0


@pytest.fixture
def uow() -> UnidadDeTrabajoEnMemoria:
    return UnidadDeTrabajoEnMemoria()


@pytest.fixture
def reloj() -> RelojFijo:
    return RelojFijo(AHORA)


def _caso(uow, reloj, **cambios) -> MoverConductores:
    opciones = {
        "intervalo": INTERVALO,
        "velocidad_merodeo_kmh": 15,
        "velocidad_viaje_kmh": 50,
        "avisar_a_m4": True,
    } | cambios
    return MoverConductores(uow, reloj, AzarFijo(), **opciones)


def _sembrar(uow, *, estado=DISPONIBLE, hace=INTERVALO, posicion=CENTRO, **atributos):
    return sembrar_conductor(
        uow,
        estado=estado,
        latitud=posicion.latitud,
        longitud=posicion.longitud,
        fecha_act_ubic=AHORA - hace,
        **atributos,
    )


def _posicion(uow, id_conductor) -> Punto:
    conductor = uow.conductores.obtener(id_conductor)
    return Punto(conductor.latitud, conductor.longitud)


@pytest.mark.parametrize("estado", [CONECTADO, DISPONIBLE])
def test_un_conductor_sin_destino_merodea_la_distancia_de_su_velocidad(uow, reloj, estado) -> None:
    conductor = _sembrar(uow, estado=estado)

    movidos = _caso(uow, reloj).ejecutar()

    assert movidos == 1
    nueva = _posicion(uow, conductor.id)
    assert distancia_metros(CENTRO, nueva) == pytest.approx(PASO_DE_MERODEO, rel=0.01)
    assert uow.conductores.obtener(conductor.id).fecha_act_ubic == AHORA


def test_un_conductor_ocupado_va_hacia_su_destino_a_la_velocidad_del_viaje(uow, reloj) -> None:
    destino = Punto(CENTRO.latitud, CENTRO.longitud + 0.02)
    conductor = _sembrar(
        uow, estado=OCUPADO, destino_latitud=destino.latitud, destino_longitud=destino.longitud
    )

    _caso(uow, reloj).ejecutar()

    nueva = _posicion(uow, conductor.id)
    assert distancia_metros(CENTRO, nueva) == pytest.approx(PASO_DE_VIAJE, rel=0.01)
    assert distancia_metros(nueva, destino) < distancia_metros(CENTRO, destino)


def test_un_conductor_ocupado_cerca_del_destino_llega_y_se_queda_alli(uow, reloj) -> None:
    destino = Punto(CENTRO.latitud + 0.0003, CENTRO.longitud)
    conductor = _sembrar(
        uow, estado=OCUPADO, destino_latitud=destino.latitud, destino_longitud=destino.longitud
    )
    caso = _caso(uow, reloj)

    caso.ejecutar()
    assert _posicion(uow, conductor.id) == destino

    reloj.avanzar(segundos=5)
    assert caso.ejecutar() == 1
    assert _posicion(uow, conductor.id) == destino
    assert uow.conductores.obtener(conductor.id).fecha_act_ubic == AHORA + INTERVALO


def test_un_conductor_ocupado_sin_destino_merodea(uow, reloj) -> None:
    conductor = _sembrar(uow, estado=OCUPADO)

    _caso(uow, reloj).ejecutar()

    nueva = _posicion(uow, conductor.id)
    assert distancia_metros(CENTRO, nueva) == pytest.approx(PASO_DE_MERODEO, rel=0.01)


def test_un_conductor_con_ubicacion_reciente_todavia_no_se_mueve(uow, reloj) -> None:
    conductor = _sembrar(uow, hace=timedelta(seconds=4))

    assert _caso(uow, reloj).ejecutar() == 0
    assert _posicion(uow, conductor.id) == CENTRO


def test_un_conductor_desconectado_no_se_mueve(uow, reloj) -> None:
    conductor = _sembrar(uow, estado=DESCONECTADO)

    assert _caso(uow, reloj).ejecutar() == 0
    assert _posicion(uow, conductor.id) == CENTRO


def test_un_conductor_sin_ubicacion_no_se_mueve(uow, reloj) -> None:
    conductor = sembrar_conductor(uow, estado=DISPONIBLE)

    assert _caso(uow, reloj).ejecutar() == 0
    assert uow.conductores.obtener(conductor.id).latitud is None


def test_cada_paso_deja_el_aviso_de_ubicacion_para_m4(uow, reloj) -> None:
    conductor = _sembrar(uow)

    _caso(uow, reloj).ejecutar()

    [aviso] = uow.avisos_m4.listar_por_conductor(conductor.id)
    nueva = _posicion(uow, conductor.id)
    assert aviso.tipo is TipoAviso.UBICACION
    assert aviso.estado is EstadoAviso.PENDIENTE
    assert aviso.contenido == {
        "latitud": nueva.latitud,
        "longitud": nueva.longitud,
        "timestamp_ubicacion": "2026-12-01T15:04:05.000000Z",
    }


def test_un_paso_nuevo_reemplaza_el_aviso_de_ubicacion_pendiente(uow, reloj) -> None:
    conductor = _sembrar(uow)
    caso = _caso(uow, reloj)

    caso.ejecutar()
    reloj.avanzar(segundos=5)
    caso.ejecutar()

    avisos = uow.avisos_m4.listar_por_conductor(conductor.id)
    assert len(avisos) == 1
    assert avisos[0].contenido["timestamp_ubicacion"] == "2026-12-01T15:04:10.000000Z"


def test_sin_m4_no_deja_avisos(uow, reloj) -> None:
    conductor = _sembrar(uow)

    _caso(uow, reloj, avisar_a_m4=False).ejecutar()

    assert uow.avisos_m4.listar_por_conductor(conductor.id) == []


def test_mueve_como_mucho_un_lote_por_vuelta(uow, reloj) -> None:
    for numero in range(3):
        _sembrar(uow, dni=f"3012345{numero}")

    caso = _caso(uow, reloj, tamano_lote=2)

    assert caso.ejecutar() == 2
    assert caso.ejecutar() == 1
    assert caso.ejecutar() == 0


def test_el_rumbo_se_conserva_entre_pasos_del_mismo_conductor(uow, reloj) -> None:
    conductor = _sembrar(uow)
    caso = _caso(uow, reloj)

    caso.ejecutar()
    primera = _posicion(uow, conductor.id)
    reloj.avanzar(segundos=5)
    caso.ejecutar()
    segunda = _posicion(uow, conductor.id)

    # Con giro nulo sigue hacia el mismo lado: la longitud no cambia y la latitud sube dos pasos.
    assert segunda.longitud == pytest.approx(CENTRO.longitud, abs=1e-9)
    assert segunda.latitud - primera.latitud == pytest.approx(
        primera.latitud - CENTRO.latitud, rel=0.01
    )


def test_un_conductor_que_no_se_puede_mover_no_frena_a_los_demas_y_renueva_su_ubicacion(
    uow, reloj
) -> None:
    # Una fila con una coordenada fuera de rango no debería existir, pero si existe, mover al
    # conductor falla; eso no puede frenar el lote ni dejarlo siempre primero en la fila.
    fuera_de_rango = Punto(95, 0)
    trabado = _sembrar(uow, hace=INTERVALO + timedelta(seconds=10), posicion=fuera_de_rango)
    normal = _sembrar(uow, dni="30123457")

    movidos = _caso(uow, reloj).ejecutar()

    assert movidos == 1
    assert distancia_metros(CENTRO, _posicion(uow, normal.id)) == pytest.approx(
        PASO_DE_MERODEO, rel=0.02
    )
    detenido = uow.conductores.obtener(trabado.id)
    assert (detenido.latitud, detenido.longitud) == (fuera_de_rango.latitud, 0)
    assert detenido.fecha_act_ubic == AHORA


def test_el_paso_sale_del_tiempo_real_desde_la_ultima_ubicacion(uow, reloj) -> None:
    # El hilo puede llegar unos segundos tarde: el conductor recorre lo que corresponde a su
    # velocidad durante ese tiempo y no menos.
    conductor = _sembrar(uow, hace=timedelta(seconds=8))

    _caso(uow, reloj).ejecutar()

    recorrido = distancia_metros(CENTRO, _posicion(uow, conductor.id))
    assert recorrido == pytest.approx(15 / 3.6 * 8, rel=0.02)


def test_tras_una_pausa_larga_el_paso_se_acota_a_dos_intervalos(uow, reloj) -> None:
    conductor = _sembrar(uow, hace=timedelta(minutes=10))

    _caso(uow, reloj).ejecutar()

    recorrido = distancia_metros(CENTRO, _posicion(uow, conductor.id))
    assert recorrido == pytest.approx(15 / 3.6 * 10, rel=0.02)


def test_la_memoria_de_rumbos_tiene_tope_y_descarta_a_los_mas_viejos(uow, reloj) -> None:
    for numero in range(4):
        _sembrar(uow, dni=f"3012345{numero}")
    caso = _caso(uow, reloj, maximo_de_rumbos=2)

    caso.ejecutar()

    assert len(caso._rumbos) == 2
