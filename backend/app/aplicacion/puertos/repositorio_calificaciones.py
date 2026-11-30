from abc import ABC, abstractmethod
from uuid import UUID

from app.dominio.calificacion import Calificacion, CalificacionCliente


class RepositorioCalificaciones(ABC):
    @abstractmethod
    def guardar(self, calificacion: Calificacion) -> Calificacion:
        """Persiste la calificación al conductor; la calificación es única por viaje."""

    @abstractmethod
    def obtener_por_viaje(self, id_viaje: UUID) -> Calificacion | None:
        """Devuelve la calificación existente para ese viaje, si la hay."""

    @abstractmethod
    def guardar_cliente(self, calificacion: CalificacionCliente) -> CalificacionCliente:
        """Persiste la calificación del conductor al cliente."""

    @abstractmethod
    def obtener_cliente(self, id_conductor: UUID, id_viaje: UUID) -> CalificacionCliente | None:
        """Devuelve la calificación al cliente de ese conductor y viaje, si existe."""
