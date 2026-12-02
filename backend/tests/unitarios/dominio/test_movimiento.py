"""Movimiento simulado del conductor: merodeo libre y avance hacia un destino.

distancia_metros(a, b) -> float
avanzar_hacia(origen, destino, metros) -> Punto
merodear(posicion, rumbo_grados, metros, azar) -> (Punto, rumbo_grados)
"""

import random

import pytest
from app.dominio.movimiento import (
    GIRO_MAXIMO_GRADOS,
    RECUADRO_RESISTENCIA,
    Punto,
    avanzar_hacia,
    distancia_metros,
    merodear,
)

CENTRO = Punto(-27.4511, -58.9867)
METROS_POR_GRADO_DE_LATITUD = 111_000


class AzarFijo:
    """Devuelve siempre el mismo giro, para fijar el resultado de un paso."""

    def __init__(self, giro: float) -> None:
        self._giro = giro

    def uniform(self, minimo: float, maximo: float) -> float:
        return self._giro


def test_la_distancia_de_un_grado_de_latitud_son_unos_111_km() -> None:
    otro = Punto(CENTRO.latitud + 1, CENTRO.longitud)

    assert distancia_metros(CENTRO, otro) == pytest.approx(METROS_POR_GRADO_DE_LATITUD, rel=0.01)


def test_la_distancia_de_un_punto_a_si_mismo_es_cero() -> None:
    assert distancia_metros(CENTRO, CENTRO) == 0


def test_avanzar_hacia_el_destino_recorre_los_metros_pedidos_en_linea_recta() -> None:
    destino = Punto(CENTRO.latitud + 0.02, CENTRO.longitud + 0.02)

    nuevo = avanzar_hacia(CENTRO, destino, 70)

    assert distancia_metros(CENTRO, nuevo) == pytest.approx(70, rel=0.01)
    assert distancia_metros(nuevo, destino) == pytest.approx(
        distancia_metros(CENTRO, destino) - 70, rel=0.01
    )


def test_avanzar_hacia_el_destino_con_menos_de_un_paso_por_recorrer_queda_en_el_destino() -> None:
    destino = Punto(CENTRO.latitud + 0.0003, CENTRO.longitud)

    assert avanzar_hacia(CENTRO, destino, 70) == destino


def test_avanzar_hacia_el_destino_estando_en_el_destino_no_se_mueve() -> None:
    assert avanzar_hacia(CENTRO, CENTRO, 70) == CENTRO


def test_merodear_avanza_los_metros_pedidos_en_el_rumbo_dado() -> None:
    nuevo, rumbo = merodear(CENTRO, 90, 20, AzarFijo(0))

    assert distancia_metros(CENTRO, nuevo) == pytest.approx(20, rel=0.01)
    assert nuevo.longitud > CENTRO.longitud
    assert nuevo.latitud == pytest.approx(CENTRO.latitud, abs=1e-6)
    assert rumbo == 90


def test_merodear_gira_a_lo_sumo_el_giro_maximo() -> None:
    _, rumbo = merodear(CENTRO, 90, 20, AzarFijo(GIRO_MAXIMO_GRADOS))

    assert rumbo == 90 + GIRO_MAXIMO_GRADOS


def test_merodear_en_el_borde_del_recuadro_da_la_vuelta_hacia_adentro() -> None:
    borde_este = Punto(CENTRO.latitud, RECUADRO_RESISTENCIA.longitud_maxima)

    nuevo, rumbo = merodear(borde_este, 90, 20, AzarFijo(0))

    assert nuevo.longitud < borde_este.longitud
    assert rumbo == 270


def test_merodear_fuera_del_recuadro_se_mueve_sin_limites() -> None:
    en_cordoba = Punto(-31.4201, -64.1888)

    nuevo, rumbo = merodear(en_cordoba, 90, 20, AzarFijo(0))

    assert distancia_metros(en_cordoba, nuevo) == pytest.approx(20, rel=0.01)
    assert rumbo == 90


def test_merodear_muchos_pasos_nunca_sale_del_recuadro() -> None:
    azar = random.Random(7)
    posicion, rumbo = CENTRO, 45.0

    for _ in range(5_000):
        posicion, rumbo = merodear(posicion, rumbo, 35, azar)
        assert RECUADRO_RESISTENCIA.contiene(posicion)


@pytest.mark.parametrize(
    "posicion",
    [
        Punto(90, 0),
        Punto(-90, 10),
        Punto(89.9999, 0),
        Punto(-27.45, 180),
        Punto(-27.45, -180),
        Punto(0, 179.9999),
    ],
)
def test_merodear_en_el_borde_del_planeta_nunca_devuelve_un_punto_fuera_de_rango(posicion) -> None:
    # El cliente puede informar cualquier coordenada válida, también las de los bordes.
    azar = random.Random(11)
    rumbo = 0.0

    for _ in range(1_000):
        posicion, rumbo = merodear(posicion, rumbo, 20, azar)
        assert -90 <= posicion.latitud <= 90
        assert -180 <= posicion.longitud <= 180


def test_se_mueven_los_conductores_conectados_disponibles_y_ocupados() -> None:
    from app.dominio.conductor import EstadoConductor
    from app.dominio.movimiento import ESTADOS_QUE_SE_MUEVEN

    assert ESTADOS_QUE_SE_MUEVEN == {
        EstadoConductor.CONECTADO,
        EstadoConductor.DISPONIBLE,
        EstadoConductor.OCUPADO,
    }
