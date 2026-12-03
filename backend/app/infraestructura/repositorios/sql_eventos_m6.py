from __future__ import annotations

from uuid import UUID

from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.aplicacion.puertos.repositorio_eventos_m6 import RepositorioEventosM6
from app.dominio.evento_viaje_m6 import EventoViajeM6
from app.infraestructura.db.modelos import EventoViajeM6 as EventoViajeM6Orm


class SqlRepositorioEventosM6(RepositorioEventosM6):
    def __init__(self, sesion: Session) -> None:
        self._sesion = sesion

    def ya_procesado(self, event_id: UUID) -> bool:
        consulta = select(EventoViajeM6Orm.id_evento_procesado).where(
            EventoViajeM6Orm.event_id == event_id
        )
        return self._sesion.scalar(consulta) is not None

    def registrar(self, evento: EventoViajeM6) -> bool:
        fila = EventoViajeM6Orm(
            event_id=evento.event_id,
            tipo=evento.tipo.value,
            trip_id=evento.trip_id,
            request_id=evento.request_id,
            driver_id=evento.driver_id,
            payload=evento.payload,
            ocurrido_en=evento.ocurrido_en,
        )
        self._sesion.add(fila)
        try:
            with self._sesion.begin_nested():
                self._sesion.flush()
        except IntegrityError:
            return False
        return True
