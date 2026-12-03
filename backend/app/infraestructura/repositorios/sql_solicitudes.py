from uuid import UUID

from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.aplicacion.puertos.repositorio_solicitudes import RepositorioSolicitudes
from app.dominio.errores import DatosInvalidos, SolicitudDuplicada
from app.dominio.solicitud import EstadoSolicitud, Solicitud
from app.dominio.vehiculo import TipoVehiculo
from app.infraestructura.db.modelos import Solicitud as SolicitudOrm
from app.infraestructura.repositorios._errores_sql import nombre_de_restriccion
from app.infraestructura.repositorios._sesion_sql import flush_aislado

RESTRICCION_OFERTA_UNICA = "pk_solicitud"


def a_dominio(fila: SolicitudOrm) -> Solicitud:
    return Solicitud(
        id=fila.oferta_id,
        solicitud_id=fila.solicitud_id,
        id_conductor=fila.id_conductor,
        tipo_vehiculo=TipoVehiculo(fila.tipo_vehiculo),
        origen_latitud=fila.origen_latitud,
        origen_longitud=fila.origen_longitud,
        destino_latitud=fila.destino_latitud,
        destino_longitud=fila.destino_longitud,
        vence_en=fila.vence_en,
        estado=EstadoSolicitud(fila.estado),
        fecha_alta=fila.fecha_alta,
    )


def _copiar_a_fila(solicitud: Solicitud, fila: SolicitudOrm) -> None:
    if solicitud.id is None:
        raise DatosInvalidos("La oferta debe tener un oferta_id")
    fila.oferta_id = solicitud.id
    fila.solicitud_id = solicitud.solicitud_id
    fila.id_conductor = solicitud.id_conductor
    fila.tipo_vehiculo = solicitud.tipo_vehiculo.value
    fila.origen_latitud = solicitud.origen_latitud
    fila.origen_longitud = solicitud.origen_longitud
    fila.destino_latitud = solicitud.destino_latitud
    fila.destino_longitud = solicitud.destino_longitud
    fila.vence_en = solicitud.vence_en
    fila.estado = solicitud.estado.value
    if solicitud.fecha_alta is not None:
        fila.fecha_alta = solicitud.fecha_alta


class SqlRepositorioSolicitudes(RepositorioSolicitudes):
    """Solo hace flush: confirmar o revertir es trabajo de la unidad de trabajo."""

    def __init__(self, sesion: Session) -> None:
        self._sesion = sesion

    def guardar(self, solicitud: Solicitud) -> Solicitud:
        fila = SolicitudOrm()
        _copiar_a_fila(solicitud, fila)
        try:
            flush_aislado(self._sesion, fila)
        except IntegrityError as error:
            if nombre_de_restriccion(error) == RESTRICCION_OFERTA_UNICA:
                raise SolicitudDuplicada("Ya existe una oferta con ese oferta_id") from error
            raise
        solicitud.id = fila.oferta_id
        return solicitud

    def obtener(self, oferta_id: UUID) -> Solicitud | None:
        fila = self._sesion.get(SolicitudOrm, oferta_id)
        return None if fila is None else a_dominio(fila)

    def ultima_por_conductor(self, id_conductor: UUID) -> Solicitud | None:
        consulta = (
            select(SolicitudOrm)
            .where(SolicitudOrm.id_conductor == id_conductor)
            .order_by(SolicitudOrm.fecha_alta.desc())
            .limit(1)
        )
        fila = self._sesion.scalars(consulta).first()
        return None if fila is None else a_dominio(fila)

    def listar_por_conductor(self, id_conductor: UUID) -> list[Solicitud]:
        consulta = (
            select(SolicitudOrm)
            .where(SolicitudOrm.id_conductor == id_conductor)
            .order_by(SolicitudOrm.fecha_alta)
        )
        return [a_dominio(fila) for fila in self._sesion.scalars(consulta)]
