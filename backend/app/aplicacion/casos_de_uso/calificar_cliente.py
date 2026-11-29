from uuid import UUID, uuid4

from app.aplicacion.casos_de_uso.encontrado import exigir_conductor
from app.aplicacion.puertos.reloj import Reloj
from app.aplicacion.puertos.unidad_de_trabajo import UnidadDeTrabajo
from app.dominio.calificacion import (
    CalificacionCliente,
    validar_comentario,
    validar_puntaje,
)
from app.dominio.errores import CalificacionDuplicada


class CalificarCliente:
    def __init__(self, uow: UnidadDeTrabajo, reloj: Reloj) -> None:
        self._uow = uow
        self._reloj = reloj

    def ejecutar(
        self,
        *,
        id_conductor: UUID,
        id_viaje: UUID,
        id_cliente: UUID,
        puntaje_cli: int,
        comentario_cli: str | None = None,
    ) -> CalificacionCliente:
        validar_puntaje(puntaje_cli)
        validar_comentario(comentario_cli)
        with self._uow:
            exigir_conductor(self._uow.conductores.obtener(id_conductor), id_conductor)
            existente = self._uow.calificaciones.obtener_cliente(id_conductor, id_viaje)
            if existente is not None:
                nueva = CalificacionCliente(
                    id_conductor=id_conductor,
                    id_viaje=id_viaje,
                    id_cliente=id_cliente,
                    puntaje_cli=puntaje_cli,
                    comentario_cli=comentario_cli,
                )
                if not existente.mismos_datos(nueva):
                    raise CalificacionDuplicada("El viaje ya fue calificado con otros datos")
                return existente

            calificacion = CalificacionCliente(
                id=uuid4(),
                id_conductor=id_conductor,
                id_viaje=id_viaje,
                id_cliente=id_cliente,
                puntaje_cli=puntaje_cli,
                comentario_cli=comentario_cli,
                fecha=self._reloj.ahora(),
            )
            guardada = self._uow.calificaciones.guardar_cliente(calificacion)
            self._uow.commit()
            return guardada
