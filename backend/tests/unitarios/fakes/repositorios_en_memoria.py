import copy
from collections.abc import Sequence
from dataclasses import dataclass, field, replace
from datetime import UTC, datetime, timedelta
from types import TracebackType
from typing import Self
from uuid import UUID, uuid4

from app.aplicacion.puertos.repositorio_avisos_m4 import RepositorioAvisosM4
from app.aplicacion.puertos.repositorio_calificaciones import RepositorioCalificaciones
from app.aplicacion.puertos.repositorio_conductores import RepositorioConductores
from app.aplicacion.puertos.repositorio_documentos import RepositorioDocumentos
from app.aplicacion.puertos.repositorio_documentos_vehiculo import (
    RepositorioDocumentosVehiculo,
)
from app.aplicacion.puertos.repositorio_eventos_m6 import RepositorioEventosM6
from app.aplicacion.puertos.repositorio_habilitaciones import (
    RepositorioHabilitaciones,
)
from app.aplicacion.puertos.repositorio_solicitudes import RepositorioSolicitudes
from app.aplicacion.puertos.repositorio_vehiculos import RepositorioVehiculos
from app.aplicacion.puertos.unidad_de_trabajo import UnidadDeTrabajo
from app.dominio.aviso_m4 import AvisoM4, EstadoAviso, TipoAviso
from app.dominio.calificacion import Calificacion, CalificacionCliente
from app.dominio.conductor import Conductor, EstadoConductor
from app.dominio.documento import Documento
from app.dominio.documento_vehiculo import DocumentoVehiculo
from app.dominio.errores import (
    CalificacionDuplicada,
    DniDuplicado,
    PatenteDuplicada,
    SolicitudDuplicada,
)
from app.dominio.evento_viaje_m6 import EventoViajeM6
from app.dominio.habilitacion import EstadoHabilitacion, EventoHabilitacion
from app.dominio.movimiento import ESTADOS_QUE_SE_MUEVEN
from app.dominio.solicitud import Solicitud
from app.dominio.vehiculo import TipoServicio, TipoVehiculo, Vehiculo


@dataclass
class _Estado:
    """Contenido de la "base" en memoria, compartido por todos los repositorios."""

    conductores: dict[UUID, Conductor] = field(default_factory=dict)
    vehiculos: dict[UUID, Vehiculo] = field(default_factory=dict)
    documentos: dict[UUID, tuple[UUID, Documento]] = field(default_factory=dict)
    solicitudes: dict[UUID, Solicitud] = field(default_factory=dict)
    calificaciones: dict[UUID, Calificacion] = field(default_factory=dict)
    calificaciones_cliente: dict[UUID, CalificacionCliente] = field(default_factory=dict)
    documentos_vehiculo: dict[UUID, tuple[UUID, DocumentoVehiculo]] = field(default_factory=dict)
    eventos_conductor: dict[UUID, list[EventoHabilitacion]] = field(default_factory=dict)
    eventos_vehiculo: dict[UUID, list[EventoHabilitacion]] = field(default_factory=dict)
    avisos_m4: dict[UUID, AvisoM4] = field(default_factory=dict)
    reservas_avisos_m4: dict[UUID, datetime] = field(default_factory=dict)
    eventos_m6: dict[UUID, EventoViajeM6] = field(default_factory=dict)

    def reemplazar_por(self, otro: "_Estado") -> None:
        self.__dict__.update(otro.__dict__)


def _guardar(entidades: dict, entidad):
    """Alta si la entidad no tiene id (se lo asigna); actualizacion si ya lo tiene."""
    if entidad.id is None:
        entidad.id = uuid4()
    entidades[entidad.id] = entidad
    return entidad


def _tiene_servicio_habilitado(vehiculo: Vehiculo, tipo_servicio: TipoServicio) -> bool:
    return any(s.tipo is tipo_servicio and s.habilitado for s in vehiculo.tipos_servicio)


class RepositorioConductoresEnMemoria(RepositorioConductores):
    def __init__(self, estado: _Estado) -> None:
        self._estado = estado

    def guardar(self, conductor: Conductor) -> Conductor:
        dni_en_uso = any(
            otro.dni == conductor.dni and otro.id != conductor.id
            for otro in self._estado.conductores.values()
        )
        if dni_en_uso:
            raise DniDuplicado(f"Ya existe un conductor con el DNI {conductor.dni}")
        if conductor.id is None:
            # Imita el server_default=now() de la base: el alta siempre trae fecha_alta.
            conductor.fecha_alta = conductor.fecha_alta or datetime.now(UTC)
        return _guardar(self._estado.conductores, conductor)

    def obtener(self, id_conductor: UUID) -> Conductor | None:
        return self._estado.conductores.get(id_conductor)

    def listar(
        self,
        *,
        habilitado: bool | None = None,
        estado: EstadoConductor | None = None,
        tipo_vehiculo: TipoVehiculo | None = None,
        tipo_servicio: TipoServicio | None = None,
    ) -> list[Conductor]:
        conductores = list(self._estado.conductores.values())
        if habilitado is not None:
            conductores = [
                c
                for c in conductores
                if (c.habilitacion is EstadoHabilitacion.APROBADA) == habilitado
            ]
        if estado is not None:
            conductores = [c for c in conductores if c.estado is estado]
        if tipo_vehiculo is not None:
            con_ese_tipo = {
                v.id_conductor for v in self._estado.vehiculos.values() if v.tipo is tipo_vehiculo
            }
            conductores = [c for c in conductores if c.id in con_ese_tipo]
        if tipo_servicio is not None:
            con_servicio_habilitado = {
                v.id_conductor
                for v in self._estado.vehiculos.values()
                if _tiene_servicio_habilitado(v, tipo_servicio)
            }
            conductores = [c for c in conductores if c.id in con_servicio_habilitado]
        return conductores

    def bloquear_para_mover(
        self, *, ahora: datetime, intervalo: timedelta, limite: int
    ) -> list[Conductor]:
        atrasados = [
            c
            for c in self._estado.conductores.values()
            if c.estado in ESTADOS_QUE_SE_MUEVEN
            and c.tiene_ubicacion
            and c.fecha_act_ubic is not None
            and c.fecha_act_ubic <= ahora - intervalo
        ]
        atrasados.sort(key=lambda c: c.fecha_act_ubic)
        return atrasados[:limite]


class RepositorioVehiculosEnMemoria(RepositorioVehiculos):
    def __init__(self, estado: _Estado) -> None:
        self._estado = estado

    def guardar(self, vehiculo: Vehiculo) -> Vehiculo:
        patente_en_uso = any(
            otro.patente == vehiculo.patente and otro.id != vehiculo.id
            for otro in self._estado.vehiculos.values()
        )
        if patente_en_uso:
            raise PatenteDuplicada(f"Ya existe un vehiculo con la patente {vehiculo.patente}")
        return _guardar(self._estado.vehiculos, vehiculo)

    def obtener(self, id_conductor: UUID, id_vehiculo: UUID) -> Vehiculo | None:
        vehiculo = self._estado.vehiculos.get(id_vehiculo)
        if vehiculo is None or vehiculo.id_conductor != id_conductor:
            return None
        return vehiculo

    def listar_por_conductor(
        self,
        id_conductor: UUID,
        *,
        tipo: TipoVehiculo | None = None,
        habilitacion: EstadoHabilitacion | None = None,
    ) -> list[Vehiculo]:
        return [
            v
            for v in self._estado.vehiculos.values()
            if v.id_conductor == id_conductor
            and (tipo is None or v.tipo is tipo)
            and (habilitacion is None or v.habilitacion is habilitacion)
        ]

    def listar_por_conductores(self, ids_conductor: Sequence[UUID]) -> dict[UUID, list[Vehiculo]]:
        por_conductor: dict[UUID, list[Vehiculo]] = {id_: [] for id_ in ids_conductor}
        for vehiculo in self._estado.vehiculos.values():
            if vehiculo.id_conductor in por_conductor:
                por_conductor[vehiculo.id_conductor].append(vehiculo)
        return por_conductor


class RepositorioDocumentosEnMemoria(RepositorioDocumentos):
    def __init__(self, estado: _Estado) -> None:
        self._estado = estado

    def guardar(self, id_conductor: UUID, documento: Documento) -> Documento:
        if documento.id is None:
            documento.id = uuid4()
        self._estado.documentos[documento.id] = (id_conductor, documento)
        return documento

    def listar_por_conductor(self, id_conductor: UUID) -> list[Documento]:
        return [
            documento
            for dueno, documento in self._estado.documentos.values()
            if dueno == id_conductor
        ]

    def listar_por_conductores(self, ids_conductor: Sequence[UUID]) -> dict[UUID, list[Documento]]:
        por_conductor: dict[UUID, list[Documento]] = {id_: [] for id_ in ids_conductor}
        for dueno, documento in self._estado.documentos.values():
            if dueno in por_conductor:
                por_conductor[dueno].append(documento)
        return por_conductor


class RepositorioHabilitacionesEnMemoria(RepositorioHabilitaciones):
    def __init__(self, estado: _Estado) -> None:
        self._estado = estado

    def registrar_evento_conductor(self, id_conductor: UUID, evento: EventoHabilitacion) -> None:
        self._estado.eventos_conductor.setdefault(id_conductor, []).append(
            replace(evento, id=uuid4())
        )

    def registrar_evento_vehiculo(self, id_vehiculo: UUID, evento: EventoHabilitacion) -> None:
        self._estado.eventos_vehiculo.setdefault(id_vehiculo, []).append(
            replace(evento, id=uuid4())
        )

    def historial_conductor(self, id_conductor: UUID) -> list[EventoHabilitacion]:
        return list(self._estado.eventos_conductor.get(id_conductor, []))

    def historial_vehiculo(self, id_vehiculo: UUID) -> list[EventoHabilitacion]:
        return list(self._estado.eventos_vehiculo.get(id_vehiculo, []))


class RepositorioSolicitudesEnMemoria(RepositorioSolicitudes):
    def __init__(self, estado: _Estado) -> None:
        self._estado = estado

    def guardar(self, solicitud: Solicitud) -> Solicitud:
        if solicitud.id is not None and solicitud.id in self._estado.solicitudes:
            raise SolicitudDuplicada(f"Ya existe una oferta con el oferta_id {solicitud.id}")
        return _guardar(self._estado.solicitudes, solicitud)

    def obtener(self, id_solicitud: UUID) -> Solicitud | None:
        return self._estado.solicitudes.get(id_solicitud)

    def ultima_por_conductor(self, id_conductor: UUID) -> Solicitud | None:
        suyas = self.listar_por_conductor(id_conductor)
        return suyas[-1] if suyas else None

    def listar_por_conductor(self, id_conductor: UUID) -> list[Solicitud]:
        return [s for s in self._estado.solicitudes.values() if s.id_conductor == id_conductor]


class RepositorioCalificacionesEnMemoria(RepositorioCalificaciones):
    def __init__(self, estado: _Estado) -> None:
        self._estado = estado

    def guardar(self, calificacion: Calificacion) -> Calificacion:
        existente = self.obtener_por_viaje(calificacion.id_viaje)
        if existente is not None and existente.id != calificacion.id:
            raise CalificacionDuplicada("El viaje ya fue calificado")
        return _guardar(self._estado.calificaciones, calificacion)

    def obtener_por_viaje(self, id_viaje: UUID) -> Calificacion | None:
        return next(
            (
                calificacion
                for calificacion in self._estado.calificaciones.values()
                if calificacion.id_viaje == id_viaje
            ),
            None,
        )

    def guardar_cliente(self, calificacion: CalificacionCliente) -> CalificacionCliente:
        existente = self.obtener_cliente(calificacion.id_conductor, calificacion.id_viaje)
        if existente is not None and existente.id != calificacion.id:
            raise CalificacionDuplicada("El viaje ya fue calificado por este conductor")
        return _guardar(self._estado.calificaciones_cliente, calificacion)

    def obtener_cliente(self, id_conductor: UUID, id_viaje: UUID) -> CalificacionCliente | None:
        return next(
            (
                calificacion
                for calificacion in self._estado.calificaciones_cliente.values()
                if calificacion.id_conductor == id_conductor and calificacion.id_viaje == id_viaje
            ),
            None,
        )


class RepositorioDocumentosVehiculoEnMemoria(RepositorioDocumentosVehiculo):
    def __init__(self, estado: _Estado) -> None:
        self._estado = estado

    def guardar(self, id_vehiculo: UUID, documento: DocumentoVehiculo) -> DocumentoVehiculo:
        if documento.id is None:
            documento.id = uuid4()
        self._estado.documentos_vehiculo[documento.id] = (id_vehiculo, documento)
        return documento

    def listar_por_vehiculo(self, id_vehiculo: UUID) -> list[DocumentoVehiculo]:
        return [
            documento
            for dueno, documento in self._estado.documentos_vehiculo.values()
            if dueno == id_vehiculo
        ]

    def listar_por_vehiculos(
        self, ids_vehiculo: Sequence[UUID]
    ) -> dict[UUID, list[DocumentoVehiculo]]:
        por_vehiculo: dict[UUID, list[DocumentoVehiculo]] = {id_: [] for id_ in ids_vehiculo}
        for dueno, documento in self._estado.documentos_vehiculo.values():
            if dueno in por_vehiculo:
                por_vehiculo[dueno].append(documento)
        return por_vehiculo


class RepositorioAvisosM4EnMemoria(RepositorioAvisosM4):
    def __init__(self, estado: _Estado) -> None:
        self._estado = estado

    def encolar(self, aviso: AvisoM4) -> AvisoM4:
        pendiente = next(
            (
                existente
                for existente in self._estado.avisos_m4.values()
                if existente.estado is EstadoAviso.PENDIENTE
                and existente.id_conductor == aviso.id_conductor
                and existente.tipo is aviso.tipo
            ),
            None,
        )
        if pendiente is None:
            guardado = replace(aviso, id=aviso.id or uuid4())
        else:
            guardado = replace(aviso, id=pendiente.id)
            self._estado.reservas_avisos_m4.pop(pendiente.id, None)
        self._estado.avisos_m4[guardado.id] = guardado
        return copy.copy(guardado)

    def reclamar(self, *, ahora: datetime, limite: int, reservado_hasta: datetime) -> list[AvisoM4]:
        vencidos = [
            aviso
            for aviso in self._estado.avisos_m4.values()
            if aviso.estado is EstadoAviso.PENDIENTE
            and aviso.proximo_intento <= ahora
            and self._estado.reservas_avisos_m4.get(aviso.id, ahora) <= ahora
        ]
        vencidos.sort(key=lambda aviso: (aviso.ocurrido_en, aviso.tipo.value))
        tomados = vencidos[:limite]
        for aviso in tomados:
            self._estado.reservas_avisos_m4[aviso.id] = reservado_hasta
        return [copy.copy(aviso) for aviso in tomados]

    def registrar_resultado(self, aviso: AvisoM4) -> bool:
        guardado = self._estado.avisos_m4.get(aviso.id)
        if (
            guardado is None
            or guardado.estado is not EstadoAviso.PENDIENTE
            or guardado.id_evento != aviso.id_evento
        ):
            return False
        self._estado.avisos_m4[aviso.id] = copy.copy(aviso)
        self._estado.reservas_avisos_m4.pop(aviso.id, None)
        return True

    def purgar_cerrados(self, *, estados_antes_de: datetime, ubicaciones_antes_de: datetime) -> int:
        limites = {
            TipoAviso.ESTADO_OPERATIVO: estados_antes_de,
            TipoAviso.UBICACION: ubicaciones_antes_de,
        }
        a_borrar = [
            aviso.id
            for aviso in self._estado.avisos_m4.values()
            if aviso.estado is not EstadoAviso.PENDIENTE and aviso.ocurrido_en < limites[aviso.tipo]
        ]
        for id_aviso in a_borrar:
            del self._estado.avisos_m4[id_aviso]
        return len(a_borrar)

    def listar_por_conductor(self, id_conductor: UUID) -> list[AvisoM4]:
        avisos = [a for a in self._estado.avisos_m4.values() if a.id_conductor == id_conductor]
        avisos.sort(key=lambda aviso: (aviso.ocurrido_en, aviso.tipo.value))
        return [copy.copy(aviso) for aviso in avisos]


class RepositorioEventosM6EnMemoria(RepositorioEventosM6):
    def __init__(self, estado: _Estado) -> None:
        self._estado = estado

    def ya_procesado(self, event_id: UUID) -> bool:
        return event_id in self._estado.eventos_m6

    def registrar(self, evento: EventoViajeM6) -> bool:
        if evento.event_id in self._estado.eventos_m6:
            return False
        self._estado.eventos_m6[evento.event_id] = copy.copy(evento)
        return True


class UnidadDeTrabajoEnMemoria(UnidadDeTrabajo):
    def __init__(self) -> None:
        self._estado = _Estado()
        self._confirmado = copy.deepcopy(self._estado)
        self.conductores = RepositorioConductoresEnMemoria(self._estado)
        self.vehiculos = RepositorioVehiculosEnMemoria(self._estado)
        self.documentos = RepositorioDocumentosEnMemoria(self._estado)
        self.habilitaciones = RepositorioHabilitacionesEnMemoria(self._estado)
        self.solicitudes = RepositorioSolicitudesEnMemoria(self._estado)
        self.calificaciones = RepositorioCalificacionesEnMemoria(self._estado)
        self.documentos_vehiculo = RepositorioDocumentosVehiculoEnMemoria(self._estado)
        self.avisos_m4 = RepositorioAvisosM4EnMemoria(self._estado)
        self.eventos_m6 = RepositorioEventosM6EnMemoria(self._estado)

    def __enter__(self) -> Self:
        return self

    def __exit__(
        self,
        tipo_excepcion: type[BaseException] | None,
        excepcion: BaseException | None,
        traza: TracebackType | None,
    ) -> None:
        self.rollback()

    def commit(self) -> None:
        self._confirmado = copy.deepcopy(self._estado)

    def rollback(self) -> None:
        self._estado.reemplazar_por(copy.deepcopy(self._confirmado))

    def bloquear_conductor(self, id_conductor: UUID) -> Conductor | None:
        return self.conductores.obtener(id_conductor)

    def bloquear_vehiculo(self, id_conductor: UUID, id_vehiculo: UUID) -> Vehiculo | None:
        return self.vehiculos.obtener(id_conductor, id_vehiculo)

    def bloquear_solicitud(self, id_solicitud: UUID) -> Solicitud | None:
        return self.solicitudes.obtener(id_solicitud)
