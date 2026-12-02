"""Avisos de M3 a M4: qué cambió en un conductor y cuándo reintentar su envío.

M4 guarda una proyección efímera del estado operativo y de la ubicación de cada conductor.
M3 la mantiene al día con un aviso por cada cambio. Un aviso vive en el outbox hasta que M4
lo recibe, lo descarta por viejo o se agotan los reintentos.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from datetime import UTC, datetime, timedelta
from enum import Enum
from typing import Any
from uuid import UUID, uuid4

from app.dominio.conductor import Conductor, EstadoConductor

# Segundos de espera antes de cada reintento: tras el primer fallo se espera 2 s, tras el
# segundo 4 s, y así hasta 32 s. Un fallo más agota los reintentos.
ESPERAS_ENTRE_REINTENTOS = (2, 4, 8, 16, 32)


class TipoAviso(Enum):
    ESTADO_OPERATIVO = "ESTADO_OPERATIVO"
    UBICACION = "UBICACION"


class EstadoAviso(Enum):
    PENDIENTE = "PENDIENTE"
    ENVIADO = "ENVIADO"
    # M4 ya tenía un dato igual o más nuevo: no hay nada que reenviar.
    DESCARTADO = "DESCARTADO"
    FALLIDO = "FALLIDO"


def formatear_instante(instante: datetime) -> str:
    """UTC con microsegundos y sufijo Z, como lo pide M4."""
    return instante.astimezone(UTC).isoformat(timespec="microseconds").replace("+00:00", "Z")


@dataclass
class AvisoM4:
    id_conductor: UUID
    tipo: TipoAviso
    # Lo que viaja a M4, sin `event_id` ni `timestamp_evento`: esos los aportan `id_evento`
    # y `ocurrido_en`.
    contenido: dict[str, Any]
    ocurrido_en: datetime
    proximo_intento: datetime
    # Identifica este contenido ante M4; el outbox lo cambia cuando un aviso nuevo reemplaza
    # a uno pendiente, así un resultado tardío del aviso viejo no pisa al nuevo.
    id_evento: UUID = field(default_factory=uuid4)
    id: UUID | None = None
    estado: EstadoAviso = EstadoAviso.PENDIENTE
    intentos: int = 0
    ultimo_error: str | None = None

    def marcar_entregado(self) -> None:
        self._exigir_pendiente()
        self.estado = EstadoAviso.ENVIADO
        self.ultimo_error = None

    def descartar(self, motivo: str) -> None:
        self._exigir_pendiente()
        self.estado = EstadoAviso.DESCARTADO
        self.ultimo_error = motivo

    def rechazar(self, motivo: str) -> None:
        """Error que no se arregla reintentando (datos inválidos, sin permiso)."""
        self._exigir_pendiente()
        self.estado = EstadoAviso.FALLIDO
        self.ultimo_error = motivo

    def registrar_fallo(self, motivo: str, ahora: datetime) -> None:
        """Error pasajero: reprograma con la espera siguiente o agota los reintentos."""
        self._exigir_pendiente()
        self.intentos += 1
        self.ultimo_error = motivo
        if self.intentos > len(ESPERAS_ENTRE_REINTENTOS):
            self.estado = EstadoAviso.FALLIDO
            return
        espera = ESPERAS_ENTRE_REINTENTOS[self.intentos - 1]
        self.proximo_intento = ahora + timedelta(seconds=espera)

    def _exigir_pendiente(self) -> None:
        if self.estado is not EstadoAviso.PENDIENTE:
            raise ValueError(f"El aviso ya no está pendiente: {self.estado.value}")


def aviso_de_estado_operativo(conductor: Conductor, ahora: datetime) -> AvisoM4:
    """Estado completo del conductor tal como lo entiende M4: conectado y disponible."""
    assert conductor.id is not None
    return AvisoM4(
        id_conductor=conductor.id,
        tipo=TipoAviso.ESTADO_OPERATIVO,
        contenido={
            "connected": conductor.estado is not EstadoConductor.DESCONECTADO,
            "available": conductor.estado is EstadoConductor.DISPONIBLE,
        },
        ocurrido_en=ahora,
        proximo_intento=ahora,
    )


def aviso_de_ubicacion(conductor: Conductor) -> AvisoM4:
    if not conductor.tiene_ubicacion or conductor.fecha_act_ubic is None:
        raise ValueError("El conductor no tiene ubicación para avisar")
    assert conductor.id is not None
    return AvisoM4(
        id_conductor=conductor.id,
        tipo=TipoAviso.UBICACION,
        contenido={
            "latitud": conductor.latitud,
            "longitud": conductor.longitud,
            "timestamp_ubicacion": formatear_instante(conductor.fecha_act_ubic),
        },
        ocurrido_en=conductor.fecha_act_ubic,
        proximo_intento=conductor.fecha_act_ubic,
    )
