"""Esquemas de las ofertas recibidas desde M5 (contrato 3.0.0)."""

from datetime import datetime
from enum import StrEnum
from uuid import UUID

from pydantic import AwareDatetime, BaseModel, Field

from app.api.esquemas.vehiculo import TipoVehiculo
from app.aplicacion.casos_de_uso.recibir_ofertas import OfertaRecibida
from app.aplicacion.casos_de_uso.resultados import (
    ResultadoLoteOfertas as ResultadoLoteOfertasDominio,
)
from app.dominio.solicitud import Solicitud as SolicitudDominio


class EstadoSolicitud(StrEnum):
    PENDIENTE = "PENDIENTE"
    VENCIDA = "VENCIDA"


class OfertaDelLote(BaseModel):
    oferta_id: UUID
    conductor_id: UUID


class LoteOfertas(BaseModel):
    solicitud_id: UUID
    origen_latitud: float = Field(ge=-90, le=90)
    origen_longitud: float = Field(ge=-180, le=180)
    destino_latitud: float = Field(ge=-90, le=90)
    destino_longitud: float = Field(ge=-180, le=180)
    tipo_vehiculo: TipoVehiculo
    ofertas: list[OfertaDelLote] = Field(min_length=1, max_length=50)
    vence_en: AwareDatetime


class ResultadoLoteOfertas(BaseModel):
    solicitud_id: UUID
    ofertas_recibidas: int = Field(ge=1)


class Solicitud(BaseModel):
    oferta_id: UUID
    solicitud_id: UUID
    id_conductor: UUID
    tipo_vehiculo: TipoVehiculo
    origen_latitud: float = Field(ge=-90, le=90)
    origen_longitud: float = Field(ge=-180, le=180)
    destino_latitud: float = Field(ge=-90, le=90)
    destino_longitud: float = Field(ge=-180, le=180)
    estado: EstadoSolicitud
    vence_en: datetime


def ofertas_del_lote(datos: LoteOfertas) -> list[OfertaRecibida]:
    return [
        OfertaRecibida(oferta_id=oferta.oferta_id, conductor_id=oferta.conductor_id)
        for oferta in datos.ofertas
    ]


def solicitud_desde_dominio(solicitud: SolicitudDominio) -> Solicitud:
    assert solicitud.id is not None
    return Solicitud(
        oferta_id=solicitud.id,
        solicitud_id=solicitud.solicitud_id,
        id_conductor=solicitud.id_conductor,
        tipo_vehiculo=TipoVehiculo(solicitud.tipo_vehiculo.value),
        origen_latitud=solicitud.origen_latitud,
        origen_longitud=solicitud.origen_longitud,
        destino_latitud=solicitud.destino_latitud,
        destino_longitud=solicitud.destino_longitud,
        estado=EstadoSolicitud(solicitud.estado.value),
        vence_en=solicitud.vence_en,
    )


def resultado_desde_dominio(
    resultado: ResultadoLoteOfertasDominio,
) -> ResultadoLoteOfertas:
    return ResultadoLoteOfertas(
        solicitud_id=resultado.solicitud_id,
        ofertas_recibidas=resultado.ofertas_recibidas,
    )
