from uuid import UUID, uuid4

from app.aplicacion.casos_de_uso.encontrado import exigir_conductor
from app.aplicacion.puertos.reloj import Reloj
from app.aplicacion.puertos.unidad_de_trabajo import UnidadDeTrabajo
from app.dominio.calificacion import Calificacion, validar_puntaje
from app.dominio.errores import CalificacionDuplicada


class CalificarConductor:
    def __init__(self, uow: UnidadDeTrabajo, reloj: Reloj) -> None:
        self._uow = uow
        self._reloj = reloj

    def ejecutar(self, *, id_conductor: UUID, id_viaje: UUID, puntaje: int) -> Calificacion:
        validar_puntaje(puntaje)
        with self._uow:
            conductor = exigir_conductor(self._uow.bloquear_conductor(id_conductor), id_conductor)
            existente = self._uow.calificaciones.obtener_por_viaje(id_viaje)
            if existente is not None:
                if existente.id_conductor != id_conductor or existente.puntaje != puntaje:
                    raise CalificacionDuplicada("El viaje ya fue calificado con otro puntaje")
                return existente

            calificacion = Calificacion(
                id=uuid4(),
                id_conductor=id_conductor,
                id_viaje=id_viaje,
                puntaje=puntaje,
                fecha=self._reloj.ahora(),
            )
            guardada = self._uow.calificaciones.guardar(calificacion)
            conductor.suma_puntajes += puntaje
            conductor.cantidad_calificaciones += 1
            self._uow.conductores.guardar(conductor)
            self._uow.commit()
            return guardada
