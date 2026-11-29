"""Oferta de viaje que M5 envió a un conductor (contrato 3.0.0).

Una oferta `PENDIENTE` vence cuando la hora del servidor supera `vence_en`. El estado
`VENCIDA` no se escribe al leer: se calcula con `estado_efectivo`. M3 no registra la
decisión del conductor: aceptar o rechazar la oferta lo hace M5.
"""

from dataclasses import dataclass
from datetime import datetime
from enum import Enum
from uuid import UUID

from app.dominio.vehiculo import TipoVehiculo


class EstadoSolicitud(Enum):
    PENDIENTE = "PENDIENTE"
    VENCIDA = "VENCIDA"


@dataclass
class Solicitud:
    solicitud_id: UUID
    id_conductor: UUID
    tipo_vehiculo: TipoVehiculo
    origen_latitud: float
    origen_longitud: float
    destino_latitud: float
    destino_longitud: float
    vence_en: datetime
    id: UUID | None = None
    estado: EstadoSolicitud = EstadoSolicitud.PENDIENTE
    fecha_alta: datetime | None = None

    def estado_efectivo(self, ahora: datetime) -> EstadoSolicitud:
        if self.estado is EstadoSolicitud.PENDIENTE and ahora > self.vence_en:
            return EstadoSolicitud.VENCIDA
        return self.estado

    def mismos_datos(self, otra: "Solicitud") -> bool:
        return (
            self.solicitud_id == otra.solicitud_id
            and self.id_conductor == otra.id_conductor
            and self.tipo_vehiculo is otra.tipo_vehiculo
            and self.origen_latitud == otra.origen_latitud
            and self.origen_longitud == otra.origen_longitud
            and self.destino_latitud == otra.destino_latitud
            and self.destino_longitud == otra.destino_longitud
            and self.vence_en == otra.vence_en
        )
