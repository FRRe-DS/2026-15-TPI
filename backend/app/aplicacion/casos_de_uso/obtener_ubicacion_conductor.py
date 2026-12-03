from datetime import timedelta
from uuid import UUID

from app.aplicacion.casos_de_uso.encontrado import exigir_conductor
from app.aplicacion.casos_de_uso.resultados import UbicacionDelConductor
from app.aplicacion.puertos.reloj import Reloj
from app.aplicacion.puertos.unidad_de_trabajo import UnidadDeTrabajo
from app.dominio.aviso_m4 import aviso_de_ubicacion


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

            # Con viaje en curso la ubicaci?n debe ser utilizable y vigente.
            if (
                conductor.id_viaje_activo is not None
                and self._reloj is not None
                and self._latitud_simulada is not None
                and self._longitud_simulada is not None
            ):
                ahora = self._reloj.ahora()
                falta_ubicacion = not conductor.tiene_ubicacion
                vieja = (
                    self._frescura_maxima is not None
                    and conductor.fecha_act_ubic is not None
                    and conductor.fecha_act_ubic < ahora - self._frescura_maxima
                )
                if falta_ubicacion or vieja:
                    conductor.fijar_ubicacion(
                        self._latitud_simulada, self._longitud_simulada, ahora
                    )
                    if self._avisar_a_m4:
                        self._uow.avisos_m4.encolar(aviso_de_ubicacion(conductor))
                    self._uow.conductores.guardar(conductor)
                    self._uow.commit()

            return UbicacionDelConductor(
                id_conductor=conductor.id,
                latitud=conductor.latitud,
                longitud=conductor.longitud,
                fecha_act_ubic=conductor.fecha_act_ubic,
            )
