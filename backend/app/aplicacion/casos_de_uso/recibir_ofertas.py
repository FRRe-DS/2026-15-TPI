from collections.abc import Sequence
from dataclasses import dataclass
from datetime import datetime
from uuid import UUID

from app.aplicacion.casos_de_uso.encontrado import exigir_conductor
from app.aplicacion.casos_de_uso.resultados import ResultadoLoteOfertas
from app.aplicacion.puertos.reloj import Reloj
from app.aplicacion.puertos.unidad_de_trabajo import UnidadDeTrabajo
from app.dominio.errores import DatosInvalidos, SolicitudDuplicada
from app.dominio.solicitud import EstadoSolicitud, Solicitud
from app.dominio.vehiculo import TipoVehiculo

MAX_OFERTAS = 50


@dataclass(frozen=True)
class OfertaRecibida:
    oferta_id: UUID
    conductor_id: UUID


class RecibirOfertas:
    def __init__(self, uow: UnidadDeTrabajo, reloj: Reloj) -> None:
        self._uow = uow
        self._reloj = reloj

    def ejecutar(
        self,
        *,
        solicitud_id: UUID,
        origen_latitud: float,
        origen_longitud: float,
        destino_latitud: float,
        destino_longitud: float,
        tipo_vehiculo: TipoVehiculo,
        ofertas: Sequence[OfertaRecibida],
        vence_en: datetime,
    ) -> ResultadoLoteOfertas:
        _validar_lote(
            solicitud_id=solicitud_id,
            origen_latitud=origen_latitud,
            origen_longitud=origen_longitud,
            destino_latitud=destino_latitud,
            destino_longitud=destino_longitud,
            ofertas=ofertas,
            vence_en=vence_en,
        )
        with self._uow:
            for oferta in ofertas:
                exigir_conductor(
                    self._uow.conductores.obtener(oferta.conductor_id), oferta.conductor_id
                )

            nuevas: list[Solicitud] = []
            for oferta in ofertas:
                existente = self._uow.solicitudes.obtener(oferta.oferta_id)
                nueva = self._nueva_solicitud(
                    oferta=oferta,
                    solicitud_id=solicitud_id,
                    origen_latitud=origen_latitud,
                    origen_longitud=origen_longitud,
                    destino_latitud=destino_latitud,
                    destino_longitud=destino_longitud,
                    tipo_vehiculo=tipo_vehiculo,
                    vence_en=vence_en,
                )
                if existente is None:
                    nuevas.append(nueva)
                elif not existente.mismos_datos(nueva):
                    raise SolicitudDuplicada(
                        f"La oferta {oferta.oferta_id} ya existe con otros datos"
                    )

            if nuevas and vence_en <= self._reloj.ahora():
                raise DatosInvalidos("vence_en debe ser posterior a la hora del servidor")

            for solicitud in nuevas:
                self._guardar_o_reconocer_reenvio(solicitud)
            self._uow.commit()
        return ResultadoLoteOfertas(solicitud_id=solicitud_id, ofertas_recibidas=len(ofertas))

    def _guardar_o_reconocer_reenvio(self, solicitud: Solicitud) -> None:
        """Guarda la oferta; si otro lote igual la guardó antes, es un reenvío y no un conflicto."""
        try:
            self._uow.solicitudes.guardar(solicitud)
        except SolicitudDuplicada:
            ganadora = self._uow.solicitudes.obtener(solicitud.id)
            if ganadora is None or not ganadora.mismos_datos(solicitud):
                raise

    def _nueva_solicitud(
        self,
        *,
        oferta: OfertaRecibida,
        solicitud_id: UUID,
        origen_latitud: float,
        origen_longitud: float,
        destino_latitud: float,
        destino_longitud: float,
        tipo_vehiculo: TipoVehiculo,
        vence_en: datetime,
    ) -> Solicitud:
        return Solicitud(
            id=oferta.oferta_id,
            solicitud_id=solicitud_id,
            id_conductor=oferta.conductor_id,
            tipo_vehiculo=tipo_vehiculo,
            origen_latitud=origen_latitud,
            origen_longitud=origen_longitud,
            destino_latitud=destino_latitud,
            destino_longitud=destino_longitud,
            vence_en=vence_en,
            estado=EstadoSolicitud.PENDIENTE,
        )


def _validar_lote(
    *,
    solicitud_id: UUID,
    origen_latitud: float,
    origen_longitud: float,
    destino_latitud: float,
    destino_longitud: float,
    ofertas: Sequence[OfertaRecibida],
    vence_en: datetime,
) -> None:
    if not isinstance(solicitud_id, UUID):
        raise DatosInvalidos("solicitud_id debe ser un UUID")
    if not 1 <= len(ofertas) <= MAX_OFERTAS:
        raise DatosInvalidos(f"El lote debe tener entre 1 y {MAX_OFERTAS} ofertas")
    if len({oferta.oferta_id for oferta in ofertas}) != len(ofertas):
        raise DatosInvalidos("Los oferta_id no pueden repetirse dentro del lote")
    if len({oferta.conductor_id for oferta in ofertas}) != len(ofertas):
        raise DatosInvalidos("Los conductores no pueden repetirse dentro del lote")
    if not -90 <= origen_latitud <= 90 or not -90 <= destino_latitud <= 90:
        raise DatosInvalidos("La latitud debe estar entre -90 y 90")
    if not -180 <= origen_longitud <= 180 or not -180 <= destino_longitud <= 180:
        raise DatosInvalidos("La longitud debe estar entre -180 y 180")
    if vence_en.tzinfo is None:
        raise DatosInvalidos("vence_en debe tener zona horaria")
