from abc import ABC, abstractmethod
from dataclasses import dataclass
from enum import Enum

from app.dominio.aviso_m4 import AvisoM4


class Veredicto(Enum):
    # M4 aplicó el aviso (o ya lo tenía aplicado).
    ENTREGADO = "ENTREGADO"
    # M4 tiene un dato igual o más nuevo: no hay nada que reenviar.
    DESCARTADO = "DESCARTADO"
    # Falla pasajera (M4 caído, timeout, límite de solicitudes): conviene volver a intentar.
    REINTENTAR = "REINTENTAR"
    # M4 lo rechazó por algo que no se arregla reenviando lo mismo.
    RECHAZADO = "RECHAZADO"


@dataclass(frozen=True)
class ResultadoEnvio:
    veredicto: Veredicto
    detalle: str = ""
    # M4 respondió que no conoce al conductor: perdió su proyección y hay que reenviarle el
    # estado operativo, que es lo que M4 pide antes de aceptar una ubicación.
    m4_sin_estado: bool = False


class ClienteM4(ABC):
    @abstractmethod
    def enviar(self, aviso: AvisoM4) -> ResultadoEnvio:
        """Envía el aviso a M4 y traduce su respuesta a un veredicto."""
