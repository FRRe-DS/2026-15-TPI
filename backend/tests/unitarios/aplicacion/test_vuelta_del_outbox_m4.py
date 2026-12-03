"""Una vuelta del trabajador del outbox: envía los avisos y, cuando toca, purga los cerrados.

VueltaDelOutboxM4(enviar, purgar).ejecutar() -> int   # cantidad de avisos enviados
"""

from app.aplicacion.casos_de_uso.vuelta_del_outbox_m4 import VueltaDelOutboxM4


class _LoggerEspia:
    def __init__(self) -> None:
        self.excepciones: list[str] = []

    def exception(self, mensaje: str, *args) -> None:
        self.excepciones.append(mensaje % args)


class _Enviar:
    def __init__(self, enviados: int = 3) -> None:
        self.enviados = enviados
        self.llamadas = 0

    def ejecutar(self) -> int:
        self.llamadas += 1
        return self.enviados


class _Purgar:
    def __init__(self, error: Exception | None = None) -> None:
        self.error = error
        self.llamadas = 0

    def ejecutar(self) -> int:
        self.llamadas += 1
        if self.error is not None:
            raise self.error
        return 7


def test_envia_los_avisos_y_purga_en_la_misma_vuelta() -> None:
    enviar, purgar = _Enviar(enviados=3), _Purgar()

    assert VueltaDelOutboxM4(enviar, purgar).ejecutar() == 3

    assert (enviar.llamadas, purgar.llamadas) == (1, 1)


def test_una_purga_fallida_no_impide_enviar_ni_tira_la_vuelta(monkeypatch) -> None:
    enviar, purgar = _Enviar(enviados=2), _Purgar(RuntimeError("base caída"))

    # Se reemplaza el logger: alembic (en otros tests) desactiva los loggers ya creados.
    registro = _LoggerEspia()
    monkeypatch.setattr("app.aplicacion.casos_de_uso.vuelta_del_outbox_m4.logger", registro)

    assert VueltaDelOutboxM4(enviar, purgar).ejecutar() == 2

    assert enviar.llamadas == 1
    assert len(registro.excepciones) == 1
    assert "purga" in registro.excepciones[0].lower()
