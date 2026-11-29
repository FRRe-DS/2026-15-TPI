from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends

from app.api.dependencias import obtener_caso_listar_solicitudes_conductor
from app.api.esquemas.solicitud import (
    EstadoSolicitud,
    Solicitud,
    solicitud_desde_dominio,
)
from app.api.seguridad import requerir_conductor_propio_u_operador
from app.aplicacion.casos_de_uso.listar_solicitudes_conductor import ListarSolicitudesConductor
from app.dominio.solicitud import EstadoSolicitud as EstadoSolicitudDominio

router = APIRouter(tags=["Solicitudes"])


@router.get(
    "/conductores/{id_conductor}/solicitudes",
    response_model=list[Solicitud],
    operation_id="listarSolicitudesConductor",
    dependencies=[Depends(requerir_conductor_propio_u_operador)],
)
def listar_solicitudes(
    id_conductor: UUID,
    caso: Annotated[ListarSolicitudesConductor, Depends(obtener_caso_listar_solicitudes_conductor)],
    estado: EstadoSolicitud | None = None,
) -> list[Solicitud]:
    solicitudes = caso.ejecutar(
        id_conductor=id_conductor,
        estado=EstadoSolicitudDominio(estado.value) if estado is not None else None,
    )
    return [solicitud_desde_dominio(solicitud) for solicitud in solicitudes]
