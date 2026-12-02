"""Hilo que repite una tarea mientras la API está en marcha (avisos a M4, movimiento simulado)."""

from __future__ import annotations

import logging
from collections.abc import Callable
from threading import Event, Thread
from typing import Protocol

logger = logging.getLogger(__name__)

ESPERA_AL_DETENER_SEGUNDOS = 10


class _Tarea(Protocol):
    def ejecutar(self) -> int: ...


class TrabajadorPeriodico:
    """Repite una tarea. Si hubo trabajo sigue enseguida; si no, espera el intervalo."""

    def __init__(
        self,
        caso: _Tarea,
        *,
        intervalo_segundos: float,
        al_detener: Callable[[], None] | None = None,
        parada: Event | None = None,
        nombre: str = "trabajador",
    ) -> None:
        """`parada` se puede compartir con el caso de uso para que corte un lote a medias."""
        self._caso = caso
        self._nombre = nombre
        self._al_detener = al_detener
        self._intervalo = intervalo_segundos
        self._detener = parada if parada is not None else Event()
        self._hilo: Thread | None = None

    @property
    def activo(self) -> bool:
        return self._hilo is not None and self._hilo.is_alive()

    def iniciar(self) -> None:
        if self._hilo is not None:
            raise RuntimeError("El trabajador ya está iniciado")
        self._hilo = Thread(target=self._correr, name=self._nombre, daemon=True)
        self._hilo.start()

    def detener(self) -> None:
        self._detener.set()
        if self._hilo is not None:
            self._hilo.join(timeout=ESPERA_AL_DETENER_SEGUNDOS)
            if self._hilo.is_alive():
                # Sigue en un envío: cerrar ahora el cliente HTTP haría fallar lo que le queda.
                # Como el hilo es daemon, el proceso lo corta igual al terminar.
                logger.warning("El trabajador %s sigue ocupado tras detenerlo", self._nombre)
                return
            self._hilo = None
        if self._al_detener is not None:
            self._al_detener()
            self._al_detener = None

    def _correr(self) -> None:
        while not self._detener.is_set():
            try:
                trabajo = self._caso.ejecutar()
            except Exception:
                logger.exception("Falló una vuelta del trabajador %s", self._nombre)
                trabajo = 0
            if trabajo == 0:
                self._detener.wait(self._intervalo)
