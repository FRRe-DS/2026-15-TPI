"""Mueve la ubicación simulada de los conductores conectados, un paso por intervalo."""

from datetime import timedelta
from uuid import UUID

from app.aplicacion.puertos.reloj import Reloj
from app.aplicacion.puertos.unidad_de_trabajo import UnidadDeTrabajo
from app.dominio.aviso_m4 import aviso_de_ubicacion
from app.dominio.conductor import Conductor, EstadoConductor
from app.dominio.movimiento import Azar, Punto, avanzar_hacia, merodear

METROS_POR_KILOMETRO = 1000
SEGUNDOS_POR_HORA = 3600
GRADOS_DE_UNA_VUELTA = 360


def _metros_por_paso(velocidad_kmh: float, intervalo: timedelta) -> float:
    return velocidad_kmh * METROS_POR_KILOMETRO / SEGUNDOS_POR_HORA * intervalo.total_seconds()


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
    ) -> None:
        self._uow = uow
        self._reloj = reloj
        self._azar = azar
        self._intervalo = intervalo
        self._paso_de_merodeo = _metros_por_paso(velocidad_merodeo_kmh, intervalo)
        self._paso_de_viaje = _metros_por_paso(velocidad_viaje_kmh, intervalo)
        self._avisar_a_m4 = avisar_a_m4
        self._tamano_lote = tamano_lote
        self._rumbos: dict[UUID, float] = {}

    def ejecutar(self) -> int:
        with self._uow:
            ahora = self._reloj.ahora()
            conductores = self._uow.conductores.bloquear_para_mover(
                ahora=ahora, intervalo=self._intervalo, limite=self._tamano_lote
            )
            for conductor in conductores:
                nueva = self._siguiente_posicion(conductor)
                conductor.fijar_ubicacion(nueva.latitud, nueva.longitud, ahora)
                self._uow.conductores.guardar(conductor)
                if self._avisar_a_m4:
                    self._uow.avisos_m4.encolar(aviso_de_ubicacion(conductor))
            self._uow.commit()
            return len(conductores)

    def _siguiente_posicion(self, conductor: Conductor) -> Punto:
        actual = Punto(conductor.latitud, conductor.longitud)
        if conductor.estado is EstadoConductor.OCUPADO and conductor.tiene_destino:
            destino = Punto(conductor.destino_latitud, conductor.destino_longitud)
            return avanzar_hacia(actual, destino, self._paso_de_viaje)
        rumbo = self._rumbos.get(conductor.id)
        if rumbo is None:
            rumbo = self._azar.uniform(0, GRADOS_DE_UNA_VUELTA)
        nueva, rumbo = merodear(actual, rumbo, self._paso_de_merodeo, self._azar)
        self._rumbos[conductor.id] = rumbo
        return nueva
