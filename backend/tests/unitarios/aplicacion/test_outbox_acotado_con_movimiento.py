"""El movimiento simulado, el envío a M4 y la purga juntos no hacen crecer el outbox sin tope.

Cada paso deja un aviso de ubicación; una vez entregado, la purga lo borra pasados unos minutos.
Sin purga, el movimiento dejaría una fila cada 5 segundos por conductor para siempre.
"""

from datetime import UTC, datetime, timedelta

from app.aplicacion.casos_de_uso.enviar_avisos_m4 import EnviarAvisosM4
from app.aplicacion.casos_de_uso.mover_conductores import MoverConductores
from app.aplicacion.casos_de_uso.purgar_avisos_m4 import PurgarAvisosM4
from app.aplicacion.puertos.cliente_m4 import ClienteM4, ResultadoEnvio, Veredicto
from app.dominio.aviso_m4 import AvisoM4
from app.dominio.conductor import EstadoConductor

from tests.unitarios.aplicacion.test_actualizar_estado_conductor import sembrar_conductor
from tests.unitarios.fakes.reloj_fijo import RelojFijo
from tests.unitarios.fakes.repositorios_en_memoria import UnidadDeTrabajoEnMemoria

AHORA = datetime(2026, 12, 1, 15, 4, 5, tzinfo=UTC)
INTERVALO = timedelta(seconds=5)
CONSERVAR_UBICACIONES = timedelta(minutes=1)
PASOS = 120  # 10 minutos a un paso cada 5 s: diez veces la ventana de retención


class _AzarFijo:
    def uniform(self, minimo: float, maximo: float) -> float:
        return 0


class _M4QueEntregaTodo(ClienteM4):
    def enviar(self, aviso: AvisoM4) -> ResultadoEnvio:
        return ResultadoEnvio(Veredicto.ENTREGADO)


def test_tras_mucho_movimiento_el_outbox_conserva_solo_la_ventana_de_retencion() -> None:
    uow = UnidadDeTrabajoEnMemoria()
    reloj = RelojFijo(AHORA)
    conductor = sembrar_conductor(
        uow,
        estado=EstadoConductor.DISPONIBLE,
        latitud=-27.4511,
        longitud=-58.9867,
        fecha_act_ubic=AHORA - INTERVALO,
    )
    mover = MoverConductores(
        uow,
        reloj,
        _AzarFijo(),
        intervalo=INTERVALO,
        velocidad_merodeo_kmh=15,
        velocidad_viaje_kmh=50,
        avisar_a_m4=True,
    )
    enviar = EnviarAvisosM4(uow, _M4QueEntregaTodo(), reloj)
    purgar = PurgarAvisosM4(
        uow, reloj, cada=timedelta(seconds=10), conservar_ubicaciones=CONSERVAR_UBICACIONES
    )

    for _ in range(PASOS):
        mover.ejecutar()
        enviar.ejecutar()
        purgar.ejecutar()
        reloj.avanzar(segundos=int(INTERVALO.total_seconds()))

    conservados = len(uow.avisos_m4.listar_por_conductor(conductor.id))
    ventana = CONSERVAR_UBICACIONES / INTERVALO  # 12 avisos de un minuto
    assert conservados <= ventana + 5
    assert conservados < PASOS / 2
