"""Proveedores de dependencias de la API.

Cada caso de uso se construye con una unidad de trabajo respaldada por una
fábrica de sesiones de SQLAlchemy y el reloj del sistema. La unidad abre y
cierra una sesión en cada transacción. Los tests reemplazan estos proveedores mediante
``app.dependency_overrides``.
"""

from __future__ import annotations

from collections.abc import Iterator
from datetime import UTC, date, datetime, timedelta
from functools import lru_cache
from typing import Annotated

from fastapi import Depends
from sqlalchemy.orm import Session, sessionmaker

from app.api.configuracion import Settings, obtener_configuracion
from app.aplicacion.casos_de_uso.accionar_habilitacion_conductor import (
    AccionarHabilitacionConductor,
)
from app.aplicacion.casos_de_uso.accionar_habilitacion_vehiculo import (
    AccionarHabilitacionVehiculo,
)
from app.aplicacion.casos_de_uso.actualizar_estado_conductor import ActualizarEstadoConductor
from app.aplicacion.casos_de_uso.calificar_cliente import CalificarCliente
from app.aplicacion.casos_de_uso.calificar_conductor import CalificarConductor
from app.aplicacion.casos_de_uso.consultar_habilitacion_conductor import (
    ConsultarHabilitacionConductor,
)
from app.aplicacion.casos_de_uso.crear_conductor import CrearConductor
from app.aplicacion.casos_de_uso.listar_conductores import ListarConductores
from app.aplicacion.casos_de_uso.listar_solicitudes_conductor import (
    ListarSolicitudesConductor,
)
from app.aplicacion.casos_de_uso.listar_tipos_servicio_vehiculo import (
    ListarTiposServicioVehiculo,
)
from app.aplicacion.casos_de_uso.listar_vehiculos import ListarVehiculos
from app.aplicacion.casos_de_uso.obtener_conductor import ObtenerConductor
from app.aplicacion.casos_de_uso.obtener_estado_conductor import ObtenerEstadoConductor
from app.aplicacion.casos_de_uso.obtener_ubicacion_conductor import ObtenerUbicacionConductor
from app.aplicacion.casos_de_uso.obtener_vehiculo import ObtenerVehiculo
from app.aplicacion.casos_de_uso.recibir_ofertas import RecibirOfertas
from app.aplicacion.casos_de_uso.registrar_documento_vehiculo import (
    RegistrarDocumentoVehiculo,
)
from app.aplicacion.casos_de_uso.registrar_licencia import RegistrarLicencia
from app.aplicacion.casos_de_uso.registrar_vehiculo import RegistrarVehiculo
from app.aplicacion.puertos.reloj import Reloj
from app.aplicacion.puertos.unidad_de_trabajo import UnidadDeTrabajo
from app.infraestructura.db.sesion import crear_sessionmaker


class RelojDelSistema(Reloj):
    def ahora(self) -> datetime:
        return datetime.now(UTC)

    def hoy(self) -> date:
        return self.ahora().date()


@lru_cache(maxsize=1)
def fabrica_de_sesiones() -> sessionmaker[Session]:
    """Crea una única fábrica de sesiones por proceso."""
    return crear_sessionmaker()


def obtener_unidad_de_trabajo() -> Iterator[UnidadDeTrabajo]:
    """Entrega una unidad que administra su sesión por transacción."""
    from app.infraestructura.repositorios.sql_unidad_de_trabajo import SqlUnidadDeTrabajo

    yield SqlUnidadDeTrabajo(fabrica_de_sesiones())


UnidadDeTrabajoInyectada = Annotated[
    UnidadDeTrabajo,
    Depends(obtener_unidad_de_trabajo),
]


def obtener_caso_crear_conductor(
    uow: UnidadDeTrabajoInyectada,
) -> CrearConductor:
    return CrearConductor(uow, RelojDelSistema())


def obtener_caso_listar_conductores(
    uow: UnidadDeTrabajoInyectada,
) -> ListarConductores:
    return ListarConductores(uow, RelojDelSistema())


def obtener_caso_obtener_conductor(
    uow: UnidadDeTrabajoInyectada,
) -> ObtenerConductor:
    return ObtenerConductor(uow, RelojDelSistema())


def obtener_caso_consultar_habilitacion_conductor(
    uow: UnidadDeTrabajoInyectada,
) -> ConsultarHabilitacionConductor:
    return ConsultarHabilitacionConductor(uow)


def obtener_caso_accionar_habilitacion_conductor(
    uow: UnidadDeTrabajoInyectada,
) -> AccionarHabilitacionConductor:
    return AccionarHabilitacionConductor(uow, RelojDelSistema())


def obtener_caso_registrar_licencia(
    uow: UnidadDeTrabajoInyectada,
) -> RegistrarLicencia:
    return RegistrarLicencia(uow, RelojDelSistema())


def obtener_caso_registrar_vehiculo(
    uow: UnidadDeTrabajoInyectada,
) -> RegistrarVehiculo:
    return RegistrarVehiculo(uow, RelojDelSistema())


def obtener_caso_listar_vehiculos(
    uow: UnidadDeTrabajoInyectada,
) -> ListarVehiculos:
    return ListarVehiculos(uow)


def obtener_caso_obtener_vehiculo(
    uow: UnidadDeTrabajoInyectada,
) -> ObtenerVehiculo:
    return ObtenerVehiculo(uow, RelojDelSistema())


def obtener_caso_accionar_habilitacion_vehiculo(
    uow: UnidadDeTrabajoInyectada,
) -> AccionarHabilitacionVehiculo:
    return AccionarHabilitacionVehiculo(uow, RelojDelSistema())


def obtener_caso_obtener_estado_conductor(
    uow: UnidadDeTrabajoInyectada,
) -> ObtenerEstadoConductor:
    return ObtenerEstadoConductor(uow)


def obtener_caso_obtener_ubicacion_conductor(
    uow: UnidadDeTrabajoInyectada,
    settings: Annotated[Settings, Depends(obtener_configuracion)],
) -> ObtenerUbicacionConductor:
    return ObtenerUbicacionConductor(
        uow,
        RelojDelSistema(),
        latitud_simulada=settings.UBICACION_SIMULADA_LATITUD,
        longitud_simulada=settings.UBICACION_SIMULADA_LONGITUD,
        avisar_a_m4=settings.integracion_m4_habilitada,
        frescura_maxima=timedelta(seconds=max(30, settings.SIMULACION_INTERVALO_SEGUNDOS * 6)),
    )


def obtener_caso_actualizar_estado_conductor(
    uow: UnidadDeTrabajoInyectada,
    settings: Annotated[Settings, Depends(obtener_configuracion)],
) -> ActualizarEstadoConductor:
    return ActualizarEstadoConductor(
        uow,
        RelojDelSistema(),
        latitud_simulada=settings.UBICACION_SIMULADA_LATITUD,
        longitud_simulada=settings.UBICACION_SIMULADA_LONGITUD,
        avisar_a_m4=settings.integracion_m4_habilitada,
    )


def obtener_caso_listar_solicitudes_conductor(
    uow: UnidadDeTrabajoInyectada,
) -> ListarSolicitudesConductor:
    return ListarSolicitudesConductor(uow, RelojDelSistema())


def obtener_caso_recibir_ofertas(
    uow: UnidadDeTrabajoInyectada,
) -> RecibirOfertas:
    return RecibirOfertas(uow, RelojDelSistema())


def obtener_caso_calificar_conductor(
    uow: UnidadDeTrabajoInyectada,
) -> CalificarConductor:
    return CalificarConductor(uow, RelojDelSistema())


def obtener_caso_calificar_cliente(
    uow: UnidadDeTrabajoInyectada,
) -> CalificarCliente:
    return CalificarCliente(uow, RelojDelSistema())


def obtener_caso_listar_tipos_servicio_vehiculo(
    uow: UnidadDeTrabajoInyectada,
) -> ListarTiposServicioVehiculo:
    return ListarTiposServicioVehiculo(uow)


def obtener_caso_registrar_documento_vehiculo(
    uow: UnidadDeTrabajoInyectada,
) -> RegistrarDocumentoVehiculo:
    return RegistrarDocumentoVehiculo(uow, RelojDelSistema())
