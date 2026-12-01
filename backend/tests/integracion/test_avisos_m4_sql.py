"""El aviso a M4 se confirma o se revierte junto con el cambio de estado, contra PostgreSQL."""

from datetime import UTC, datetime

import pytest
from app.aplicacion.casos_de_uso.actualizar_estado_conductor import ActualizarEstadoConductor
from app.aplicacion.casos_de_uso.enviar_avisos_m4 import EnviarAvisosM4
from app.aplicacion.puertos.cliente_m4 import ClienteM4, ResultadoEnvio, Veredicto
from app.dominio.aviso_m4 import AvisoM4, EstadoAviso, TipoAviso
from app.dominio.conductor import EstadoConductor
from app.dominio.errores import ConductorNoHabilitado
from app.infraestructura.db.modelos import Conductor as ConductorOrm
from app.infraestructura.repositorios.sql_unidad_de_trabajo import SqlUnidadDeTrabajo

from tests.unitarios.fakes.reloj_fijo import RelojFijo

pytestmark = pytest.mark.integration

AHORA = datetime(2026, 12, 1, 15, 4, 5, 123456, tzinfo=UTC)


class ClienteQueGuarda(ClienteM4):
    def __init__(self) -> None:
        self.enviados: list[AvisoM4] = []

    def enviar(self, aviso: AvisoM4) -> ResultadoEnvio:
        self.enviados.append(aviso)
        return ResultadoEnvio(Veredicto.ENTREGADO)


def _sembrar_conductor(fabrica_sesiones, *, habilitado: bool):
    with fabrica_sesiones() as sesion:
        fila = ConductorOrm(
            dni="30123456",
            nombre="Ana",
            apellido="Perez",
            telefono="+54 379 4000000",
            email="ana@example.com",
            estado_habilitacion="APROBADA" if habilitado else "PENDIENTE",
            estado="DESCONECTADO",
        )
        sesion.add(fila)
        sesion.commit()
        return fila.id_conductor


def _avisos(fabrica_sesiones, id_conductor) -> list[AvisoM4]:
    with SqlUnidadDeTrabajo(fabrica_sesiones) as uow:
        return uow.avisos_m4.listar_por_conductor(id_conductor)


def _actualizar(fabrica_sesiones) -> ActualizarEstadoConductor:
    return ActualizarEstadoConductor(
        SqlUnidadDeTrabajo(fabrica_sesiones),
        RelojFijo(AHORA),
        latitud_simulada=-27.4511,
        longitud_simulada=-58.9867,
        avisar_a_m4=True,
    )


def test_el_cambio_de_estado_deja_sus_avisos_y_el_envio_los_cierra(
    fabrica_sesiones, sesion_bd
) -> None:
    id_conductor = _sembrar_conductor(fabrica_sesiones, habilitado=True)

    _actualizar(fabrica_sesiones).ejecutar(
        id_conductor=id_conductor, estado=EstadoConductor.CONECTADO
    )

    pendientes = _avisos(fabrica_sesiones, id_conductor)
    assert [(a.tipo, a.estado) for a in pendientes] == [
        (TipoAviso.ESTADO_OPERATIVO, EstadoAviso.PENDIENTE),
        (TipoAviso.UBICACION, EstadoAviso.PENDIENTE),
    ]

    cliente = ClienteQueGuarda()
    envio = EnviarAvisosM4(SqlUnidadDeTrabajo(fabrica_sesiones), cliente, RelojFijo(AHORA))
    assert envio.ejecutar() == 2

    assert [a.tipo for a in cliente.enviados] == [TipoAviso.ESTADO_OPERATIVO, TipoAviso.UBICACION]
    assert [a.estado for a in _avisos(fabrica_sesiones, id_conductor)] == [EstadoAviso.ENVIADO] * 2
    assert envio.ejecutar() == 0


def test_un_cambio_rechazado_no_deja_avisos(fabrica_sesiones, sesion_bd) -> None:
    id_conductor = _sembrar_conductor(fabrica_sesiones, habilitado=False)

    with pytest.raises(ConductorNoHabilitado):
        _actualizar(fabrica_sesiones).ejecutar(
            id_conductor=id_conductor, estado=EstadoConductor.DISPONIBLE
        )

    assert _avisos(fabrica_sesiones, id_conductor) == []
