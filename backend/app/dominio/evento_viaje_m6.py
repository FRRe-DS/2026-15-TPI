"""Eventos de viaje publicados por M6 que M3 consume desde RabbitMQ."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime
from enum import StrEnum
from typing import Any
from uuid import UUID


class TipoEventoViajeM6(StrEnum):
    TRIP_CREATED = "trip.created"
    TRIP_ARRIVED = "trip.arrived"
    TRIP_STARTED = "trip.started"
    TRIP_COMPLETED = "trip.completed"
    TRIP_CANCELLED = "trip.cancelled"


@dataclass(frozen=True)
class EventoViajeM6:
    event_id: UUID
    tipo: TipoEventoViajeM6
    ocurrido_en: datetime
    trip_id: UUID
    request_id: UUID | None
    driver_id: UUID
    client_id: UUID | None
    vehicle_id: UUID | None
    vehicle_type: str | None
    reservation_id: UUID | None
    payload: dict[str, Any]
