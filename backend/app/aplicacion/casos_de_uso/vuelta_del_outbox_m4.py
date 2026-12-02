import logging
from typing import Protocol

logger = logging.getLogger(__name__)


class _Paso(Protocol):
    def ejecutar(self) -> int: ...


class VueltaDelOutboxM4:
    """Lo que hace el trabajador en cada vuelta: enviar los avisos y limpiar los ya cerrados.

    La purga es secundaria: si falla, se registra y los envíos siguen.
    """

    def __init__(self, enviar: _Paso, purgar: _Paso) -> None:
        self._enviar = enviar
        self._purgar = purgar

    def ejecutar(self) -> int:
        """Devuelve cuántos avisos intentó enviar."""
        try:
            self._purgar.ejecutar()
        except Exception:
            logger.exception("Falló la purga de avisos cerrados del outbox de M4")
        return self._enviar.ejecutar()
