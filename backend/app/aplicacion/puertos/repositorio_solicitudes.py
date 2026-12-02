from abc import ABC, abstractmethod
from uuid import UUID

from app.dominio.solicitud import Solicitud


class RepositorioSolicitudes(ABC):
    @abstractmethod
    def guardar(self, solicitud: Solicitud) -> Solicitud:
        """Persiste la oferta con su ``oferta_id``; falla si ya existe."""

    @abstractmethod
    def obtener(self, oferta_id: UUID) -> Solicitud | None:
        """Devuelve la oferta por su ``oferta_id``, o None si no existe."""

    @abstractmethod
    def ultima_por_conductor(self, id_conductor: UUID) -> Solicitud | None:
        """Devuelve la oferta más reciente del conductor, o None si no recibió ninguna."""

    @abstractmethod
    def listar_por_conductor(self, id_conductor: UUID) -> list[Solicitud]:
        """Lista todas las ofertas del conductor, en orden de alta."""
