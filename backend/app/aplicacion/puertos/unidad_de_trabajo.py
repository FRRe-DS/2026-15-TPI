from abc import ABC, abstractmethod
from types import TracebackType
from typing import Self
from uuid import UUID

from app.aplicacion.puertos.repositorio_avisos_m4 import RepositorioAvisosM4
from app.aplicacion.puertos.repositorio_calificaciones import RepositorioCalificaciones
from app.aplicacion.puertos.repositorio_conductores import RepositorioConductores
from app.aplicacion.puertos.repositorio_documentos import RepositorioDocumentos
from app.aplicacion.puertos.repositorio_documentos_vehiculo import (
    RepositorioDocumentosVehiculo,
)
from app.aplicacion.puertos.repositorio_eventos_m6 import RepositorioEventosM6
from app.aplicacion.puertos.repositorio_habilitaciones import (
    RepositorioHabilitaciones,
)
from app.aplicacion.puertos.repositorio_solicitudes import RepositorioSolicitudes
from app.aplicacion.puertos.repositorio_vehiculos import RepositorioVehiculos
from app.dominio.conductor import Conductor
from app.dominio.solicitud import Solicitud
from app.dominio.vehiculo import Vehiculo


class UnidadDeTrabajo(ABC):
    conductores: RepositorioConductores
    vehiculos: RepositorioVehiculos
    documentos: RepositorioDocumentos
    habilitaciones: RepositorioHabilitaciones
    solicitudes: RepositorioSolicitudes
    calificaciones: RepositorioCalificaciones
    documentos_vehiculo: RepositorioDocumentosVehiculo
    avisos_m4: RepositorioAvisosM4
    eventos_m6: RepositorioEventosM6

    @abstractmethod
    def __enter__(self) -> Self:
        """Abre la transacción."""

    @abstractmethod
    def __exit__(
        self,
        tipo_excepcion: type[BaseException] | None,
        excepcion: BaseException | None,
        traza: TracebackType | None,
    ) -> None:
        """Cierra la transacción; revierte los cambios no confirmados."""

    @abstractmethod
    def commit(self) -> None:
        """Confirma los cambios de la transacción."""

    @abstractmethod
    def rollback(self) -> None:
        """Descarta los cambios de la transacción."""

    @abstractmethod
    def bloquear_conductor(self, id_conductor: UUID) -> Conductor | None:
        """Obtiene el conductor con bloqueo de fila (SELECT ... FOR UPDATE).

        Devuelve el valor vigente en la base aunque la transacción ya haya leído al conductor.
        """

    @abstractmethod
    def bloquear_vehiculo(self, id_conductor: UUID, id_vehiculo: UUID) -> Vehiculo | None:
        """Obtiene el vehículo del conductor con bloqueo de fila (SELECT ... FOR UPDATE).

        Devuelve el valor vigente en la base aunque la transacción ya haya leído el vehículo.
        """

    @abstractmethod
    def bloquear_solicitud(self, id_solicitud: UUID) -> Solicitud | None:
        """Obtiene la solicitud con bloqueo de fila (SELECT ... FOR UPDATE).

        Devuelve el valor vigente en la base aunque la transacción ya haya leído la solicitud:
        quien la relee tras esperar el bloqueo debe ver la respuesta que otra transacción
        confirmó mientras tanto, no la copia que la sesión tenía cargada.
        """
