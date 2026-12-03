"""Caso de uso `enviar_avisos_m4`: vacía el outbox hacia M4 con reintentos.

EnviarAvisosM4(uow, cliente, reloj, *, tamano_lote=20, reserva=timedelta(seconds=60))
EnviarAvisosM4.ejecutar() -> int   # cantidad de avisos que intentó enviar
"""

from datetime import UTC, datetime, timedelta

import pytest
from app.aplicacion.casos_de_uso.enviar_avisos_m4 import EnviarAvisosM4
from app.aplicacion.puertos.cliente_m4 import ClienteM4, ResultadoEnvio, Veredicto
from app.dominio.aviso_m4 import (
    ESPERAS_ENTRE_REINTENTOS,
    AvisoM4,
    EstadoAviso,
    TipoAviso,
    aviso_de_estado_operativo,
    aviso_de_ubicacion,
)
from app.dominio.conductor import Conductor, EstadoConductor

from tests.ids import uid
from tests.unitarios.fakes.reloj_fijo import RelojFijo
from tests.unitarios.fakes.repositorios_en_memoria import UnidadDeTrabajoEnMemoria

AHORA = datetime(2026, 12, 1, 15, 4, 5, tzinfo=UTC)


class ClienteM4Guionado(ClienteM4):
    """Responde lo que se le indique y recuerda qué avisos recibió."""

    def __init__(self, *resultados: ResultadoEnvio | Exception) -> None:
        self._resultados = list(resultados)
        self.enviados: list[AvisoM4] = []
        self.al_enviar = None

    def enviar(self, aviso: AvisoM4) -> ResultadoEnvio:
        self.enviados.append(aviso)
        if self.al_enviar is not None:
            self.al_enviar(aviso)
        resultado = self._resultados.pop(0) if self._resultados else ENTREGADO
        if isinstance(resultado, Exception):
            raise resultado
        return resultado


ENTREGADO = ResultadoEnvio(Veredicto.ENTREGADO)
REINTENTAR = ResultadoEnvio(Veredicto.REINTENTAR, "503")
RECHAZADO = ResultadoEnvio(Veredicto.RECHAZADO, "422")
DESCARTADO = ResultadoEnvio(Veredicto.DESCARTADO, "409 timestamp anterior")
M4_SIN_ESTADO = ResultadoEnvio(Veredicto.REINTENTAR, "404", m4_sin_estado=True)


@pytest.fixture
def uow() -> UnidadDeTrabajoEnMemoria:
    return UnidadDeTrabajoEnMemoria()


@pytest.fixture
def reloj() -> RelojFijo:
    return RelojFijo(AHORA)


def _conductor(numero: int = 1) -> Conductor:
    conductor = Conductor(
        dni="30123456",
        nombre="Ana",
        apellido="Gomez",
        telefono="+5491100000000",
        email="ana@example.com",
        estado=EstadoConductor.CONECTADO,
        id=uid(numero),
    )
    conductor.fijar_ubicacion(-27.4511, -58.9867, AHORA)
    return conductor


def _encolar(uow, aviso: AvisoM4) -> AvisoM4:
    guardado = uow.avisos_m4.encolar(aviso)
    uow.commit()
    return guardado


def _caso(uow, cliente, reloj, **opciones) -> EnviarAvisosM4:
    return EnviarAvisosM4(uow, cliente, reloj, **opciones)


def _avisos(uow, numero: int = 1) -> list[AvisoM4]:
    return uow.avisos_m4.listar_por_conductor(uid(numero))


def test_sin_avisos_pendientes_no_envia_nada(uow, reloj) -> None:
    cliente = ClienteM4Guionado()

    assert _caso(uow, cliente, reloj).ejecutar() == 0
    assert cliente.enviados == []


def test_un_aviso_entregado_queda_enviado_y_no_se_reenvia(uow, reloj) -> None:
    _encolar(uow, aviso_de_estado_operativo(_conductor(), AHORA))
    cliente = ClienteM4Guionado(ENTREGADO)
    caso = _caso(uow, cliente, reloj)

    assert caso.ejecutar() == 1
    assert caso.ejecutar() == 0

    assert [a.estado for a in _avisos(uow)] == [EstadoAviso.ENVIADO]
    assert len(cliente.enviados) == 1


def test_no_envia_un_aviso_que_todavia_no_toca(uow, reloj) -> None:
    aviso = aviso_de_estado_operativo(_conductor(), AHORA)
    aviso.proximo_intento = AHORA + timedelta(seconds=2)
    _encolar(uow, aviso)
    cliente = ClienteM4Guionado()

    assert _caso(uow, cliente, reloj).ejecutar() == 0
    assert cliente.enviados == []


def test_un_fallo_pasajero_reprograma_el_aviso(uow, reloj) -> None:
    _encolar(uow, aviso_de_estado_operativo(_conductor(), AHORA))

    _caso(uow, ClienteM4Guionado(REINTENTAR), reloj).ejecutar()

    [aviso] = _avisos(uow)
    assert aviso.estado is EstadoAviso.PENDIENTE
    assert aviso.intentos == 1
    assert aviso.proximo_intento == AHORA + timedelta(seconds=ESPERAS_ENTRE_REINTENTOS[0])
    assert aviso.ultimo_error == "503"


def test_tras_seis_fallos_seguidos_el_aviso_queda_fallido(uow, reloj) -> None:
    _encolar(uow, aviso_de_estado_operativo(_conductor(), AHORA))
    cliente = ClienteM4Guionado(*[REINTENTAR] * 10)
    caso = _caso(uow, cliente, reloj)

    for _ in range(10):
        caso.ejecutar()
        reloj.avanzar(segundos=60)

    [aviso] = _avisos(uow)
    assert aviso.estado is EstadoAviso.FALLIDO
    assert len(cliente.enviados) == len(ESPERAS_ENTRE_REINTENTOS) + 1


def test_un_rechazo_deja_fallido_sin_reintentar(uow, reloj) -> None:
    _encolar(uow, aviso_de_estado_operativo(_conductor(), AHORA))
    cliente = ClienteM4Guionado(RECHAZADO)
    caso = _caso(uow, cliente, reloj)

    caso.ejecutar()
    reloj.avanzar(segundos=3600)
    caso.ejecutar()

    [aviso] = _avisos(uow)
    assert aviso.estado is EstadoAviso.FALLIDO
    assert aviso.ultimo_error == "422"
    assert len(cliente.enviados) == 1


def test_un_dato_que_m4_ya_tiene_mas_nuevo_se_descarta(uow, reloj) -> None:
    _encolar(uow, aviso_de_estado_operativo(_conductor(), AHORA))

    _caso(uow, ClienteM4Guionado(DESCARTADO), reloj).ejecutar()

    [aviso] = _avisos(uow)
    assert aviso.estado is EstadoAviso.DESCARTADO
    assert aviso.ultimo_error == "409 timestamp anterior"


def test_si_el_cliente_lanza_una_excepcion_se_reintenta_y_no_se_pierden_los_demas(
    uow, reloj
) -> None:
    _encolar(uow, aviso_de_estado_operativo(_conductor(1), AHORA))
    _encolar(uow, aviso_de_estado_operativo(_conductor(2), AHORA))
    cliente = ClienteM4Guionado(RuntimeError("se cayó el cliente"), ENTREGADO)

    assert _caso(uow, cliente, reloj).ejecutar() == 2

    [primero] = _avisos(uow, 1)
    [segundo] = _avisos(uow, 2)
    assert primero.estado is EstadoAviso.PENDIENTE
    assert primero.ultimo_error == "RuntimeError"
    assert segundo.estado is EstadoAviso.ENVIADO


def test_el_estado_operativo_sale_antes_que_la_ubicacion(uow, reloj) -> None:
    conductor = _conductor()
    _encolar(uow, aviso_de_ubicacion(conductor))
    _encolar(uow, aviso_de_estado_operativo(conductor, AHORA))
    cliente = ClienteM4Guionado()

    _caso(uow, cliente, reloj).ejecutar()

    assert [a.tipo for a in cliente.enviados] == [TipoAviso.ESTADO_OPERATIVO, TipoAviso.UBICACION]


def test_respeta_el_tamano_del_lote(uow, reloj) -> None:
    for numero in (1, 2, 3):
        _encolar(uow, aviso_de_estado_operativo(_conductor(numero), AHORA))
    cliente = ClienteM4Guionado()
    caso = _caso(uow, cliente, reloj, tamano_lote=2)

    assert caso.ejecutar() == 2
    assert caso.ejecutar() == 1


def test_un_aviso_reservado_por_otra_instancia_no_se_envia(uow, reloj) -> None:
    _encolar(uow, aviso_de_estado_operativo(_conductor(), AHORA))
    uow.avisos_m4.reclamar(ahora=AHORA, limite=10, reservado_hasta=AHORA + timedelta(seconds=60))
    cliente = ClienteM4Guionado()

    assert _caso(uow, cliente, reloj).ejecutar() == 0

    reloj.avanzar(segundos=61)
    assert _caso(uow, cliente, reloj).ejecutar() == 1


def test_el_resultado_de_un_aviso_reemplazado_durante_el_envio_no_pisa_al_nuevo(uow, reloj) -> None:
    conductor = _conductor()
    _encolar(uow, aviso_de_estado_operativo(conductor, AHORA))

    def llega_un_cambio_mientras_se_envia(_: AvisoM4) -> None:
        conductor.estado = EstadoConductor.OCUPADO
        _encolar(uow, aviso_de_estado_operativo(conductor, AHORA + timedelta(seconds=1)))

    cliente = ClienteM4Guionado(ENTREGADO)
    cliente.al_enviar = llega_un_cambio_mientras_se_envia

    _caso(uow, cliente, reloj).ejecutar()

    [aviso] = _avisos(uow)
    assert aviso.estado is EstadoAviso.PENDIENTE
    assert aviso.contenido == {"connected": True, "available": False}


def _guardar_conductor(uow, conductor: Conductor) -> None:
    uow.conductores.guardar(conductor)
    uow.commit()


def test_si_m4_no_tiene_al_conductor_la_ubicacion_reencola_su_estado_operativo(uow, reloj) -> None:
    conductor = _conductor()
    conductor.estado = EstadoConductor.DISPONIBLE
    _guardar_conductor(uow, conductor)
    _encolar(uow, aviso_de_ubicacion(conductor))

    _caso(uow, ClienteM4Guionado(M4_SIN_ESTADO), reloj).ejecutar()

    por_tipo = {a.tipo: a for a in _avisos(uow)}
    ubicacion = por_tipo[TipoAviso.UBICACION]
    assert (ubicacion.estado, ubicacion.intentos) == (EstadoAviso.PENDIENTE, 1)
    estado_operativo = por_tipo[TipoAviso.ESTADO_OPERATIVO]
    assert estado_operativo.estado is EstadoAviso.PENDIENTE
    assert estado_operativo.contenido == {"connected": True, "available": True}
    assert estado_operativo.ocurrido_en == AHORA


def test_un_reintento_comun_de_la_ubicacion_no_encola_el_estado_operativo(uow, reloj) -> None:
    conductor = _conductor()
    _guardar_conductor(uow, conductor)
    _encolar(uow, aviso_de_ubicacion(conductor))

    _caso(uow, ClienteM4Guionado(REINTENTAR), reloj).ejecutar()

    assert [a.tipo for a in _avisos(uow)] == [TipoAviso.UBICACION]


def test_al_pedir_la_parada_deja_sin_tocar_los_avisos_que_faltan(uow, reloj) -> None:
    for numero in (1, 2, 3):
        conductor = _conductor(numero)
        _encolar(uow, aviso_de_estado_operativo(conductor, AHORA))
    parada: list[bool] = []
    cliente = ClienteM4Guionado()
    cliente.al_enviar = lambda aviso: parada.append(True)

    _caso(uow, cliente, reloj, debe_detenerse=lambda: bool(parada)).ejecutar()

    assert len(cliente.enviados) == 1
    pendientes = [
        a for numero in (1, 2, 3) for a in _avisos(uow, numero) if a.estado is EstadoAviso.PENDIENTE
    ]
    assert len(pendientes) == 2
    assert all(a.intentos == 0 for a in pendientes)
