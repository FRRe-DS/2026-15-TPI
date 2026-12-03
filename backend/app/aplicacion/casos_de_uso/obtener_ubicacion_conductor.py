from datetime import timedelta
from uuid import UUID

from app.aplicacion.casos_de_uso.encontrado import exigir_conductor
from app.aplicacion.casos_de_uso.resultados import UbicacionDelConductor
from app.aplicacion.puertos.reloj import Reloj
from app.aplicacion.puertos.unidad_de_trabajo import UnidadDeTrabajo
from app.dominio.aviso_m4 import aviso_de_ubicacion
from app.dominio.conductor import Conductor


class ObtenerUbicacionConductor:
    def __init__(
        self,
        uow: UnidadDeTrabajo,
        reloj: Reloj | None = None,
        *,
        latitud_simulada: float | None = None,
        longitud_simulada: float | None = None,
        avisar_a_m4: bool = False,
        frescura_maxima: timedelta | None = None,
    ) -> None:
        self._uow = uow
        self._reloj = reloj
        self._latitud_simulada = latitud_simulada
        self._longitud_simulada = longitud_simulada
        self._avisar_a_m4 = avisar_a_m4
        self._frescura_maxima = frescura_maxima

    def ejecutar(self, *, id_conductor: UUID) -> UbicacionDelConductor:
        with self._uow:
            conductor = exigir_conductor(self._uow.bloquear_conductor(id_conductor), id_conductor)

            # Con viaje en curso la ubicación debe ser utilizable y vigente.
            if conductor.id_viaje_activo is not None and self._debe_renovar(conductor):
                self._renovar_ubicacion(conductor)

            return UbicacionDelConductor(
                id_conductor=conductor.id,
                latitud=conductor.latitud,
                longitud=conductor.longitud,
                fecha_act_ubic=conductor.fecha_act_ubic,
            )

    def _debe_renovar(self, conductor: Conductor) -> bool:
        if self._reloj is None:
            return False
        if not conductor.tiene_ubicacion:
            return self._latitud_simulada is not None and self._longitud_simulada is not None
        return (
            self._frescura_maxima is not None
            and conductor.fecha_act_ubic is not None
            and conductor.fecha_act_ubic < self._reloj.ahora() - self._frescura_maxima
        )

    def _renovar_ubicacion(self, conductor: Conductor) -> None:
        """Conserva el punto del conductor; el simulado inicial es solo para quien no tiene."""
        if conductor.tiene_ubicacion:
            latitud, longitud = conductor.latitud, conductor.longitud
        else:
            latitud, longitud = self._latitud_simulada, self._longitud_simulada
        conductor.fijar_ubicacion(latitud, longitud, self._reloj.ahora())
        if self._avisar_a_m4:
            self._uow.avisos_m4.encolar(aviso_de_ubicacion(conductor))
        self._uow.conductores.guardar(conductor)
        self._uow.commit()
