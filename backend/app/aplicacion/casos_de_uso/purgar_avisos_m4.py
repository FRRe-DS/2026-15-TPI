from datetime import datetime, timedelta

from app.aplicacion.puertos.reloj import Reloj
from app.aplicacion.puertos.unidad_de_trabajo import UnidadDeTrabajo


class PurgarAvisosM4:
    """Borra del outbox los avisos cerrados que ya no sirven, como mucho una vez por intervalo.

    Los de estado operativo se conservan días: son pocos y sirven para diagnosticar y reencolar.
    Los de ubicación, minutos: el movimiento simulado deja uno por conductor cada pocos
    segundos y guardarlos sería un historial de posiciones sin uso. Cada tipo tiene una sola
    ventana para todos sus estados, así se borra primero lo más viejo y el último aviso de un
    conductor nunca queda tapado por uno anterior.
    """

    def __init__(
        self,
        uow: UnidadDeTrabajo,
        reloj: Reloj,
        *,
        cada: timedelta = timedelta(minutes=5),
        conservar_estados: timedelta = timedelta(days=7),
        conservar_ubicaciones: timedelta = timedelta(minutes=10),
    ) -> None:
        self._uow = uow
        self._reloj = reloj
        self._cada = cada
        self._conservar_estados = conservar_estados
        self._conservar_ubicaciones = conservar_ubicaciones
        self._proxima_purga: datetime | None = None

    def ejecutar(self) -> int:
        """Purga si ya toca y devuelve cuántos avisos borró."""
        ahora = self._reloj.ahora()
        if self._proxima_purga is not None and ahora < self._proxima_purga:
            return 0
        with self._uow:
            borrados = self._uow.avisos_m4.purgar_cerrados(
                estados_antes_de=ahora - self._conservar_estados,
                ubicaciones_antes_de=ahora - self._conservar_ubicaciones,
            )
            self._uow.commit()
        self._proxima_purga = ahora + self._cada
        return borrados
