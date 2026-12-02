from abc import ABC, abstractmethod
from datetime import datetime
from uuid import UUID

from app.dominio.aviso_m4 import AvisoM4


class RepositorioAvisosM4(ABC):
    """Outbox de avisos a M4.

    Guarda como mucho un aviso pendiente por conductor y tipo: como cada PUT reemplaza el
    estado completo, solo importa el último.
    """

    @abstractmethod
    def encolar(self, aviso: AvisoM4) -> AvisoM4:
        """Guarda el aviso como pendiente.

        Si el conductor ya tiene uno pendiente del mismo tipo, lo reemplaza: toma el contenido,
        el instante y un `id_evento` nuevos, y vuelve a empezar con los reintentos.
        """

    @abstractmethod
    def reclamar(self, *, ahora: datetime, limite: int, reservado_hasta: datetime) -> list[AvisoM4]:
        """Toma los avisos pendientes que ya toca enviar, del más viejo al más nuevo.

        Los reserva hasta `reservado_hasta` para que otra instancia no los envíe a la vez; si
        quien los tomó se cae, la reserva vence y se vuelven a tomar. Con el mismo instante,
        el estado operativo sale antes que la ubicación.
        """

    @abstractmethod
    def registrar_resultado(self, aviso: AvisoM4) -> bool:
        """Guarda cómo terminó el envío y libera la reserva.

        Devuelve False, sin cambiar nada, si el aviso fue reemplazado por otro más nuevo
        mientras se enviaba (cambió su `id_evento`) o ya no estaba pendiente.
        """

    @abstractmethod
    def purgar_cerrados(self, *, estados_antes_de: datetime, ubicaciones_antes_de: datetime) -> int:
        """Borra los avisos que ya no están pendientes y ocurrieron antes del límite de su tipo.

        Los de estado operativo se juzgan con `estados_antes_de` y los de ubicación con
        `ubicaciones_antes_de`. Nunca toca un pendiente. Devuelve cuántos borró.
        """

    @abstractmethod
    def listar_por_conductor(self, id_conductor: UUID) -> list[AvisoM4]:
        """Avisos del conductor en cualquier estado, del más viejo al más nuevo (diagnóstico)."""
