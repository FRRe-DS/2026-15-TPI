from __future__ import annotations

from abc import ABC, abstractmethod
from uuid import UUID

from app.dominio.evento_viaje_m6 import EventoViajeM6


class RepositorioEventosM6(ABC):
    @abstractmethod
    def ya_procesado(self, event_id: UUID) -> bool:
        """True si el evento ya fue aplicado o ya se registr? su recepci?n."""

    @abstractmethod
    def registrar(self, evento: EventoViajeM6) -> bool:
        """Persiste la recepci?n del evento. Devuelve False si ya exist?a."""
