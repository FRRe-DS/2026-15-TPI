"""Esquemas de las calificaciones del contrato 3.0.0."""

from datetime import datetime
from uuid import UUID

from pydantic import BaseModel, StrictInt

from app.dominio.calificacion import (
    Calificacion as CalificacionDominio,
)
from app.dominio.calificacion import (
    CalificacionCliente as CalificacionClienteDominio,
)


class CalificacionConductorRequest(BaseModel):
    id_viaje: UUID
    puntaje: StrictInt


class CalificacionConductor(BaseModel):
    id: UUID
    id_viaje: UUID
    id_conductor: UUID
    puntaje: int
    fecha: datetime


class CalificacionClienteRequest(BaseModel):
    id_viaje: UUID
    id_cliente: UUID
    puntaje_cli: StrictInt
    comentario_cli: str | None = None


class CalificacionCliente(BaseModel):
    id: UUID
    id_viaje: UUID
    id_conductor: UUID
    id_cliente: UUID
    puntaje_cli: int
    comentario_cli: str | None = None
    fecha: datetime


def calificacion_conductor_desde_dominio(
    calificacion: CalificacionDominio,
) -> CalificacionConductor:
    assert calificacion.id is not None and calificacion.fecha is not None
    return CalificacionConductor(
        id=calificacion.id,
        id_viaje=calificacion.id_viaje,
        id_conductor=calificacion.id_conductor,
        puntaje=calificacion.puntaje,
        fecha=calificacion.fecha,
    )


def calificacion_cliente_desde_dominio(
    calificacion: CalificacionClienteDominio,
) -> CalificacionCliente:
    assert calificacion.id is not None and calificacion.fecha is not None
    return CalificacionCliente(
        id=calificacion.id,
        id_viaje=calificacion.id_viaje,
        id_conductor=calificacion.id_conductor,
        id_cliente=calificacion.id_cliente,
        puntaje_cli=calificacion.puntaje_cli,
        comentario_cli=calificacion.comentario_cli,
        fecha=calificacion.fecha,
    )
