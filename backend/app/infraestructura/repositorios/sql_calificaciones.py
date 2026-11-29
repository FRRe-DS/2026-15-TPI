from uuid import UUID

from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.aplicacion.puertos.repositorio_calificaciones import RepositorioCalificaciones
from app.dominio.calificacion import Calificacion, CalificacionCliente
from app.dominio.errores import CalificacionDuplicada, DatosInvalidos
from app.infraestructura.db.modelos import Calificacion as CalificacionOrm
from app.infraestructura.db.modelos import CalificacionCliente as CalificacionClienteOrm
from app.infraestructura.repositorios._errores_sql import nombre_de_restriccion
from app.infraestructura.repositorios._sesion_sql import flush_aislado

RESTRICCION_VIAJE_UNICO = "uq_calificacion_id_viaje"
RESTRICCION_CLIENTE_UNICO = "uq_calificacion_cliente_conductor_viaje"


def calificacion_a_dominio(fila: CalificacionOrm) -> Calificacion:
    return Calificacion(
        id=fila.id,
        id_conductor=fila.id_conductor,
        id_viaje=fila.id_viaje,
        puntaje=fila.puntaje,
        fecha=fila.fecha,
    )


def calificacion_cliente_a_dominio(fila: CalificacionClienteOrm) -> CalificacionCliente:
    return CalificacionCliente(
        id=fila.id_calificacion_cliente,
        id_conductor=fila.id_conductor,
        id_viaje=fila.id_viaje,
        id_cliente=fila.id_cliente,
        puntaje_cli=fila.puntaje_cli,
        comentario_cli=fila.comentario_cli,
        fecha=fila.fecha,
    )


class SqlRepositorioCalificaciones(RepositorioCalificaciones):
    """Solo hace flush: la unidad de trabajo confirma o revierte la transacción."""

    def __init__(self, sesion: Session) -> None:
        self._sesion = sesion

    def guardar(self, calificacion: Calificacion) -> Calificacion:
        if calificacion.id is None or calificacion.fecha is None:
            raise DatosInvalidos("La calificación debe traer id y fecha")
        fila = CalificacionOrm(
            id=calificacion.id,
            id_conductor=calificacion.id_conductor,
            id_viaje=calificacion.id_viaje,
            puntaje=calificacion.puntaje,
            fecha=calificacion.fecha,
        )
        try:
            flush_aislado(self._sesion, fila)
        except IntegrityError as error:
            if nombre_de_restriccion(error) == RESTRICCION_VIAJE_UNICO:
                raise CalificacionDuplicada("El viaje ya fue calificado") from error
            raise
        return calificacion

    def obtener_por_viaje(self, id_viaje: UUID) -> Calificacion | None:
        consulta = select(CalificacionOrm).where(CalificacionOrm.id_viaje == id_viaje)
        fila = self._sesion.scalars(consulta).first()
        return None if fila is None else calificacion_a_dominio(fila)

    def guardar_cliente(self, calificacion: CalificacionCliente) -> CalificacionCliente:
        if calificacion.id is None or calificacion.fecha is None:
            raise DatosInvalidos("La calificación debe traer id y fecha")
        fila = CalificacionClienteOrm(
            id_calificacion_cliente=calificacion.id,
            id_conductor=calificacion.id_conductor,
            id_viaje=calificacion.id_viaje,
            id_cliente=calificacion.id_cliente,
            puntaje_cli=calificacion.puntaje_cli,
            comentario_cli=calificacion.comentario_cli,
            fecha=calificacion.fecha,
        )
        try:
            flush_aislado(self._sesion, fila)
        except IntegrityError as error:
            if nombre_de_restriccion(error) == RESTRICCION_CLIENTE_UNICO:
                raise CalificacionDuplicada(
                    "El viaje ya fue calificado por este conductor"
                ) from error
            raise
        return calificacion

    def obtener_cliente(self, id_conductor: UUID, id_viaje: UUID) -> CalificacionCliente | None:
        consulta = select(CalificacionClienteOrm).where(
            CalificacionClienteOrm.id_conductor == id_conductor,
            CalificacionClienteOrm.id_viaje == id_viaje,
        )
        fila = self._sesion.scalars(consulta).first()
        return None if fila is None else calificacion_cliente_a_dominio(fila)
