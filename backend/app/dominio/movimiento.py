"""Movimiento simulado de un conductor sobre el plano de Resistencia.

Son cuentas puras: no leen la hora ni la base. Las distancias usan una aproximación plana,
suficiente para los pocos metros de un paso. El rumbo se mide en grados desde el norte,
en sentido horario (0 norte, 90 este).
"""

import math
from dataclasses import dataclass
from typing import Protocol

from app.dominio.conductor import EstadoConductor

# Un conductor desconectado no tiene app activa: su última ubicación queda como está.
ESTADOS_QUE_SE_MUEVEN = frozenset(
    {EstadoConductor.CONECTADO, EstadoConductor.DISPONIBLE, EstadoConductor.OCUPADO}
)
METROS_POR_GRADO = 111_000.0
GIRO_MAXIMO_GRADOS = 30.0


@dataclass(frozen=True)
class Punto:
    latitud: float
    longitud: float


@dataclass(frozen=True)
class Recuadro:
    latitud_minima: float
    latitud_maxima: float
    longitud_minima: float
    longitud_maxima: float

    def contiene(self, punto: Punto) -> bool:
        return (
            self.latitud_minima <= punto.latitud <= self.latitud_maxima
            and self.longitud_minima <= punto.longitud <= self.longitud_maxima
        )


RECUADRO_RESISTENCIA = Recuadro(
    latitud_minima=-27.60,
    latitud_maxima=-27.32,
    longitud_minima=-59.12,
    longitud_maxima=-58.78,
)


class Azar(Protocol):
    def uniform(self, minimo: float, maximo: float) -> float: ...


def _metros_por_grado_de_longitud(latitud: float) -> float:
    return METROS_POR_GRADO * math.cos(math.radians(latitud))


def _desplazamiento_en_metros(origen: Punto, destino: Punto) -> tuple[float, float]:
    """Metros hacia el norte y hacia el este que separan el origen del destino."""
    hacia_el_norte = (destino.latitud - origen.latitud) * METROS_POR_GRADO
    hacia_el_este = (destino.longitud - origen.longitud) * _metros_por_grado_de_longitud(
        origen.latitud
    )
    return hacia_el_norte, hacia_el_este


def distancia_metros(a: Punto, b: Punto) -> float:
    hacia_el_norte, hacia_el_este = _desplazamiento_en_metros(a, b)
    return math.hypot(hacia_el_norte, hacia_el_este)


def _desplazar(origen: Punto, hacia_el_norte: float, hacia_el_este: float) -> Punto:
    return Punto(
        latitud=origen.latitud + hacia_el_norte / METROS_POR_GRADO,
        longitud=origen.longitud + hacia_el_este / _metros_por_grado_de_longitud(origen.latitud),
    )


def avanzar_hacia(origen: Punto, destino: Punto, metros: float) -> Punto:
    """Avanza en línea recta hacia el destino; si queda a un paso o menos, llega."""
    faltan = distancia_metros(origen, destino)
    if faltan <= metros:
        return destino
    hacia_el_norte, hacia_el_este = _desplazamiento_en_metros(origen, destino)
    proporcion = metros / faltan
    return _desplazar(origen, hacia_el_norte * proporcion, hacia_el_este * proporcion)


def _es_coordenada_valida(punto: Punto) -> bool:
    return -90 <= punto.latitud <= 90 and -180 <= punto.longitud <= 180


def _paso_con_rumbo(posicion: Punto, rumbo_grados: float, metros: float) -> Punto:
    angulo = math.radians(rumbo_grados)
    return _desplazar(posicion, metros * math.cos(angulo), metros * math.sin(angulo))


def merodear(
    posicion: Punto,
    rumbo_grados: float,
    metros: float,
    azar: Azar,
    recuadro: Recuadro = RECUADRO_RESISTENCIA,
) -> tuple[Punto, float]:
    """Un paso de paseo aleatorio: conserva el rumbo con un giro chico y rebota en el borde."""
    rumbo = (rumbo_grados + azar.uniform(-GIRO_MAXIMO_GRADOS, GIRO_MAXIMO_GRADOS)) % 360
    # Una ubicación fuera del recuadro (informada por el cliente) no tiene borde que respetar,
    # pero ningún paso puede salirse del planeta: cerca de los polos o del antimeridiano un
    # paso daría una latitud o longitud imposible.
    estaba_dentro = recuadro.contiene(posicion)

    def permitido(punto: Punto) -> bool:
        return _es_coordenada_valida(punto) and (recuadro.contiene(punto) or not estaba_dentro)

    nuevo = _paso_con_rumbo(posicion, rumbo, metros)
    if permitido(nuevo):
        return nuevo, rumbo
    rumbo_de_vuelta = (rumbo + 180) % 360
    de_vuelta = _paso_con_rumbo(posicion, rumbo_de_vuelta, metros)
    if permitido(de_vuelta):
        return de_vuelta, rumbo_de_vuelta
    return posicion, rumbo_de_vuelta
