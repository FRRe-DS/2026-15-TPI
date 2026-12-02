"""El trabajador repite una tarea en un hilo propio hasta que se lo detiene.

TrabajadorPeriodico(caso, *, intervalo_segundos) -> .iniciar(), .detener()
"""

import threading
from threading import Event

import pytest
from app.infraestructura.trabajador_periodico import TrabajadorPeriodico

ESPERA_MAXIMA = 5


class CasoFalso:
    def __init__(self, *resultados: int | Exception) -> None:
        self._resultados = list(resultados)
        self.llamadas = 0
        self.llamado = Event()

    def ejecutar(self) -> int:
        self.llamadas += 1
        self.llamado.set()
        resultado = self._resultados.pop(0) if self._resultados else 0
        if isinstance(resultado, Exception):
            raise resultado
        return resultado


def test_ejecuta_el_caso_de_uso_hasta_que_se_lo_detiene() -> None:
    caso = CasoFalso()
    trabajador = TrabajadorPeriodico(caso, intervalo_segundos=0.01)

    trabajador.iniciar()
    assert caso.llamado.wait(ESPERA_MAXIMA)
    trabajador.detener()

    llamadas_al_detener = caso.llamadas
    assert llamadas_al_detener >= 1
    assert trabajador.activo is False
    assert caso.llamadas == llamadas_al_detener


def test_una_excepcion_no_mata_al_trabajador() -> None:
    caso = CasoFalso(RuntimeError("base caída"), 0, 0, 0)
    trabajador = TrabajadorPeriodico(caso, intervalo_segundos=0.01)

    trabajador.iniciar()
    try:
        while caso.llamadas < 3:
            assert caso.llamado.wait(ESPERA_MAXIMA)
            caso.llamado.clear()
    finally:
        trabajador.detener()

    assert caso.llamadas >= 3


def test_si_hubo_trabajo_sigue_sin_esperar_el_intervalo() -> None:
    caso = CasoFalso(5, 5, 5, 0)
    trabajador = TrabajadorPeriodico(caso, intervalo_segundos=3600)

    trabajador.iniciar()
    try:
        # Con un intervalo de una hora, solo llega a cuatro llamadas si no espera tras trabajar.
        for _ in range(100):
            if caso.llamadas >= 4:
                break
            caso.llamado.wait(0.05)
    finally:
        trabajador.detener()

    assert caso.llamadas >= 4


def test_el_hilo_lleva_el_nombre_indicado() -> None:
    caso = CasoFalso()
    trabajador = TrabajadorPeriodico(caso, intervalo_segundos=0.01, nombre="simulacion-ubicacion")

    trabajador.iniciar()
    try:
        assert caso.llamado.wait(ESPERA_MAXIMA)
        assert "simulacion-ubicacion" in {hilo.name for hilo in threading.enumerate()}
    finally:
        trabajador.detener()


def test_iniciar_dos_veces_no_crea_otro_hilo() -> None:
    trabajador = TrabajadorPeriodico(CasoFalso(), intervalo_segundos=0.01)

    trabajador.iniciar()
    try:
        with pytest.raises(RuntimeError, match="ya está iniciado"):
            trabajador.iniciar()
    finally:
        trabajador.detener()


def test_detener_sin_haber_iniciado_no_falla() -> None:
    TrabajadorPeriodico(CasoFalso(), intervalo_segundos=0.01).detener()


def test_detener_avisa_a_quien_comparta_la_senal_de_parada() -> None:
    parada = Event()
    trabajador = TrabajadorPeriodico(CasoFalso(), intervalo_segundos=0.01, parada=parada)

    trabajador.iniciar()
    trabajador.detener()

    assert parada.is_set()


def test_si_el_hilo_sigue_ocupado_al_agotarse_la_espera_no_se_cierran_sus_recursos(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr("app.infraestructura.trabajador_periodico.ESPERA_AL_DETENER_SEGUNDOS", 0.05)
    liberar = Event()

    class CasoTrabado:
        def __init__(self) -> None:
            self.entro = Event()

        def ejecutar(self) -> int:
            self.entro.set()
            liberar.wait(ESPERA_MAXIMA)
            return 0

    caso = CasoTrabado()
    cerrado: list[bool] = []
    trabajador = TrabajadorPeriodico(
        caso, intervalo_segundos=0.01, al_detener=lambda: cerrado.append(True)
    )
    trabajador.iniciar()
    assert caso.entro.wait(ESPERA_MAXIMA)

    try:
        trabajador.detener()
        # Cerrar el cliente HTTP con un envío en curso haría fallar los avisos que quedan.
        assert cerrado == []
        assert trabajador.activo is True
    finally:
        liberar.set()


def test_el_log_de_una_vuelta_fallida_dice_que_trabajador_fue(monkeypatch) -> None:
    # Se reemplaza el logger: alembic (en otros tests) desactiva los loggers ya creados.
    mensajes: list[str] = []

    class LoggerEspia:
        def exception(self, mensaje: str, *args) -> None:
            mensajes.append(mensaje % args)

        def warning(self, *args) -> None:
            pass

    monkeypatch.setattr("app.infraestructura.trabajador_periodico.logger", LoggerEspia())
    caso = CasoFalso(RuntimeError("base caída"))
    trabajador = TrabajadorPeriodico(caso, intervalo_segundos=0.01, nombre="simulacion-ubicacion")

    trabajador.iniciar()
    try:
        assert caso.llamado.wait(ESPERA_MAXIMA)
        for _ in range(100):
            if mensajes:
                break
            threading.Event().wait(0.01)
    finally:
        trabajador.detener()

    assert mensajes == ["Falló una vuelta del trabajador simulacion-ubicacion"]
