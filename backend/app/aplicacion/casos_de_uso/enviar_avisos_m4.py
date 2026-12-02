import logging
from collections.abc import Callable
from datetime import timedelta

from app.aplicacion.puertos.cliente_m4 import ClienteM4, ResultadoEnvio, Veredicto
from app.aplicacion.puertos.reloj import Reloj
from app.aplicacion.puertos.unidad_de_trabajo import UnidadDeTrabajo
from app.dominio.aviso_m4 import AvisoM4, aviso_de_estado_operativo

logger = logging.getLogger(__name__)


class EnviarAvisosM4:
    """Vacía el outbox hacia M4: toma los avisos que ya tocan, los envía y anota el resultado.

    Tomar y anotar son transacciones cortas; el envío de red va entre las dos, sin ninguna
    transacción abierta ni fila bloqueada.
    """

    def __init__(
        self,
        uow: UnidadDeTrabajo,
        cliente: ClienteM4,
        reloj: Reloj,
        *,
        tamano_lote: int = 20,
        reserva: timedelta = timedelta(seconds=60),
        debe_detenerse: Callable[[], bool] = lambda: False,
    ) -> None:
        self._uow = uow
        self._cliente = cliente
        self._reloj = reloj
        self._tamano_lote = tamano_lote
        self._reserva = reserva
        self._debe_detenerse = debe_detenerse

    def ejecutar(self) -> int:
        """Envía un lote y devuelve cuántos avisos intentó.

        Si se pide detener a mitad del lote, los que faltan quedan como estaban: reservados,
        sin sumar un intento que nunca ocurrió, y se retoman cuando vence la reserva.
        """
        avisos = self._reclamar()
        intentados = 0
        for aviso in avisos:
            if self._debe_detenerse():
                break
            self._anotar(aviso, self._enviar(aviso))
            intentados += 1
        return intentados

    def _reclamar(self) -> list[AvisoM4]:
        ahora = self._reloj.ahora()
        with self._uow:
            avisos = self._uow.avisos_m4.reclamar(
                ahora=ahora, limite=self._tamano_lote, reservado_hasta=ahora + self._reserva
            )
            self._uow.commit()
        return avisos

    def _enviar(self, aviso: AvisoM4) -> ResultadoEnvio:
        try:
            return self._cliente.enviar(aviso)
        except Exception as error:
            logger.exception("Falló el envío a M4 del aviso %s", aviso.id)
            return ResultadoEnvio(Veredicto.REINTENTAR, type(error).__name__)

    def _anotar(self, aviso: AvisoM4, resultado: ResultadoEnvio) -> None:
        match resultado.veredicto:
            case Veredicto.ENTREGADO:
                aviso.marcar_entregado()
            case Veredicto.DESCARTADO:
                aviso.descartar(resultado.detalle)
            case Veredicto.RECHAZADO:
                aviso.rechazar(resultado.detalle)
            case Veredicto.REINTENTAR:
                aviso.registrar_fallo(resultado.detalle, self._reloj.ahora())
        with self._uow:
            if self._uow.avisos_m4.registrar_resultado(aviso):
                if resultado.m4_sin_estado:
                    self._reencolar_estado_operativo(aviso)
                self._uow.commit()
        if resultado.veredicto in (Veredicto.RECHAZADO, Veredicto.REINTENTAR):
            self._registrar_en_log(aviso, resultado)

    def _reencolar_estado_operativo(self, aviso: AvisoM4) -> None:
        """M4 no tiene al conductor (se reinició o el aviso de estado se agotó): se lo reenvía."""
        conductor = self._uow.conductores.obtener(aviso.id_conductor)
        if conductor is not None:
            self._uow.avisos_m4.encolar(aviso_de_estado_operativo(conductor, self._reloj.ahora()))

    @staticmethod
    def _registrar_en_log(aviso: AvisoM4, resultado: ResultadoEnvio) -> None:
        logger.warning(
            "Aviso %s a M4 (%s, conductor %s): %s %s, estado %s, intentos %d",
            aviso.id,
            aviso.tipo.value,
            aviso.id_conductor,
            resultado.veredicto.value,
            resultado.detalle,
            aviso.estado.value,
            aviso.intentos,
        )
