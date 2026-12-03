from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, Path

from app.api.dependencias import (
    obtener_caso_listar_solicitudes_conductor,
    obtener_caso_recibir_ofertas,
)
from app.api.esquemas.solicitud import (
    EstadoSolicitud,
    LoteOfertas,
    ResultadoLoteOfertas,
    Solicitud,
    ofertas_del_lote,
    resultado_desde_dominio,
    solicitud_desde_dominio,
)
from app.api.seguridad import requerir_conductor_propio_u_operador, requerir_recibir_ofertas
from app.aplicacion.casos_de_uso.listar_solicitudes_conductor import (
    ListarSolicitudesConductor,
)
from app.aplicacion.casos_de_uso.recibir_ofertas import RecibirOfertas
from app.dominio.solicitud import EstadoSolicitud as EstadoSolicitudDominio
from app.dominio.vehiculo import TipoVehiculo as TipoVehiculoDominio

router = APIRouter(tags=["Solicitudes"])


@router.get(
    "/conductores/{id_conductor}/solicitudes",
    response_model=list[Solicitud],
    operation_id="listarSolicitudesConductor",
    dependencies=[Depends(requerir_conductor_propio_u_operador)],
)
def listar_solicitudes(
    id_conductor: Annotated[UUID, Path()],
    caso: Annotated[ListarSolicitudesConductor, Depends(obtener_caso_listar_solicitudes_conductor)],
    estado: EstadoSolicitud | None = None,
) -> list[Solicitud]:
    solicitudes = caso.ejecutar(
        id_conductor=id_conductor,
        estado=EstadoSolicitudDominio(estado.value) if estado is not None else None,
    )
    return [solicitud_desde_dominio(solicitud) for solicitud in solicitudes]


@router.post(
    "/solicitudes/ofertas/lotes",
    response_model=ResultadoLoteOfertas,
    operation_id="recibirOfertas",
    dependencies=[Depends(requerir_recibir_ofertas)],
)
def recibir_ofertas(
    datos: LoteOfertas,
    caso: Annotated[RecibirOfertas, Depends(obtener_caso_recibir_ofertas)],
) -> ResultadoLoteOfertas:
    resultado = caso.ejecutar(
        solicitud_id=datos.solicitud_id,
        origen_latitud=datos.origen_latitud,
        origen_longitud=datos.origen_longitud,
        destino_latitud=datos.destino_latitud,
        destino_longitud=datos.destino_longitud,
        tipo_vehiculo=TipoVehiculoDominio(datos.tipo_vehiculo.value),
        ofertas=ofertas_del_lote(datos),
        vence_en=datos.vence_en,
    )
    return resultado_desde_dominio(resultado)
