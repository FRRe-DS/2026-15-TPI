"""Calificaciones que M3 guarda: conductor (M2) y cliente (app del conductor)."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime
from uuid import UUID

from app.dominio.errores import DatosInvalidos


def validar_puntaje(puntaje: int) -> None:
    if isinstance(puntaje, bool) or not isinstance(puntaje, int) or not 1 <= puntaje <= 5:
        raise DatosInvalidos("El puntaje debe estar entre 1 y 5")


def validar_comentario(comentario: str | None) -> None:
    if comentario is not None and len(comentario) > 500:
        raise DatosInvalidos("El comentario no puede superar los 500 caracteres")


@dataclass
class Calificacion:
    id_conductor: UUID
    id_viaje: UUID
    puntaje: int
    id: UUID | None = None
    fecha: datetime | None = None

    def mismos_datos(self, otra: Calificacion) -> bool:
        return self.id_conductor == otra.id_conductor and self.puntaje == otra.puntaje


@dataclass
class CalificacionCliente:
    id_conductor: UUID
    id_viaje: UUID
    id_cliente: UUID
    puntaje_cli: int
    comentario_cli: str | None = None
    id: UUID | None = None
    fecha: datetime | None = None

    def mismos_datos(self, otra: CalificacionCliente) -> bool:
        return (
            self.id_cliente == otra.id_cliente
            and self.puntaje_cli == otra.puntaje_cli
            and self.comentario_cli == otra.comentario_cli
        )
