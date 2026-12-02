"""Mueve la ubicación simulada de los conductores conectados, un paso por intervalo."""

import logging
from datetime import datetime, timedelta
from uuid import UUID

from app.aplicacion.puertos.reloj import Reloj
from app.aplicacion.puertos.unidad_de_trabajo import UnidadDeTrabajo
from app.dominio.aviso_m4 import aviso_de_ubicacion
from app.dominio.conductor import Conductor, EstadoConductor
from app.dominio.errores import DatosInvalidos
from app.dominio.movimiento import Azar, Punto, avanzar_hacia, merodear

logger = logging.getLogger(__name__)

METROS_POR_KILOMETRO = 1000
SEGUNDOS_POR_HORA = 3600
GRADOS_DE_UNA_VUELTA = 360


# Tras una pausa larga del hilo, el conductor no salta de golpe todo lo que "debía" recorrer.
INTERVALOS_MAXIMOS_POR_PASO = 2


def _metros_por_segundo(velocidad_kmh: float) -> float:
    return velocidad_kmh * METROS_POR_KILOMETRO / SEGUNDOS_POR_HORA


class MoverConductores:
    """Un conductor ocupado con destino va hacia él; los demás merodean por Resistencia.

    Al llegar, el conductor se queda en el destino y sigue renovando su ubicación, como un
    vehículo detenido que sigue informando su posición. Si `avisar_a_m4` está activo, cada paso
    deja su aviso de ubicación en el outbox dentro de la misma transacción.
    """

    def __init__(
        self,
        uow: UnidadDeTrabajo,
        reloj: Reloj,
        azar: Azar,
        *,
        intervalo: timedelta,
        velocidad_merodeo_kmh: float,
        velocidad_viaje_kmh: float,
        avisar_a_m4: bool,
        tamano_lote: int = 50,
        maximo_de_rumbos: int = 10_000,
    ) -> None:
        self._uow = uow
        self._reloj = reloj
        self._azar = azar
        self._intervalo = intervalo
        self._velocidad_de_merodeo = _metros_por_segundo(velocidad_merodeo_kmh)
        self._velocidad_de_viaje = _metros_por_segundo(velocidad_viaje_kmh)
        self._avisar_a_m4 = avisar_a_m4
        self._tamano_lote = tamano_lote
        # Rumbo de cada conductor que merodea; con tope para que no crezca con cada conductor
        # visto: al pasarse, se olvida el que hace más que no se mueve.
        self._rumbos: dict[UUID, float] = {}
        self._maximo_de_rumbos = maximo_de_rumbos

    def ejecutar(self) -> int:
        with self._uow:
            ahora = self._reloj.ahora()
            conductores = self._uow.conductores.bloquear_para_mover(
                ahora=ahora, intervalo=self._intervalo, limite=self._tamano_lote
            )
            movidos = 0
            for conductor in conductores:
                se_movio = self._mover(conductor, ahora)
                self._uow.conductores.guardar(conductor)
                if se_movio:
                    movidos += 1
                    if self._avisar_a_m4:
                        self._uow.avisos_m4.encolar(aviso_de_ubicacion(conductor))
            self._uow.commit()
            return movidos

    def _mover(self, conductor: Conductor, ahora: datetime) -> bool:
        """Da el paso; si no se puede, deja al conductor donde está pero con la fecha renovada.

        Un conductor que falla no frena al resto del lote, y como `bloquear_para_mover` toma
        primero al más atrasado, renovar su fecha evita que vuelva a quedar siempre primero.
        """
        try:
            nueva = self._siguiente_posicion(conductor, self._segundos_del_paso(conductor, ahora))
            conductor.fijar_ubicacion(nueva.latitud, nueva.longitud, ahora)
        except DatosInvalidos:
            logger.warning("No se pudo mover al conductor %s; se renueva donde está", conductor.id)
            conductor.fecha_act_ubic = ahora
            return False
        return True

    def _segundos_del_paso(self, conductor: Conductor, ahora: datetime) -> float:
        """El tiempo real desde su última ubicación, con un tope de dos intervalos."""
        transcurrido = (ahora - conductor.fecha_act_ubic).total_seconds()
        return min(transcurrido, INTERVALOS_MAXIMOS_POR_PASO * self._intervalo.total_seconds())

    def _siguiente_posicion(self, conductor: Conductor, segundos: float) -> Punto:
        actual = Punto(conductor.latitud, conductor.longitud)
        if conductor.estado is EstadoConductor.OCUPADO and conductor.tiene_destino:
            destino = Punto(conductor.destino_latitud, conductor.destino_longitud)
            return avanzar_hacia(actual, destino, self._velocidad_de_viaje * segundos)
        rumbo = self._rumbos.get(conductor.id)
        if rumbo is None:
            rumbo = self._azar.uniform(0, GRADOS_DE_UNA_VUELTA)
        nueva, rumbo = merodear(actual, rumbo, self._velocidad_de_merodeo * segundos, self._azar)
        self._recordar_rumbo(conductor.id, rumbo)
        return nueva

    def _recordar_rumbo(self, id_conductor: UUID, rumbo: float) -> None:
        self._rumbos.pop(id_conductor, None)
        self._rumbos[id_conductor] = rumbo
        while len(self._rumbos) > self._maximo_de_rumbos:
            del self._rumbos[next(iter(self._rumbos))]
