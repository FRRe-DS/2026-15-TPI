from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, Path, status

from app.api.dependencias import (
    obtener_caso_calificar_cliente,
    obtener_caso_calificar_conductor,
)
from app.api.esquemas.calificacion import (
    CalificacionCliente,
    CalificacionClienteRequest,
    CalificacionConductor,
    CalificacionConductorRequest,
    calificacion_cliente_desde_dominio,
    calificacion_conductor_desde_dominio,
)
from app.api.seguridad import (
    requerir_calificar_conductor,
    requerir_conductor_propio_u_operador,
)
from app.aplicacion.casos_de_uso.calificar_cliente import CalificarCliente
from app.aplicacion.casos_de_uso.calificar_conductor import CalificarConductor

router = APIRouter(tags=["Calificación"])


@router.post(
    "/conductores/{id_conductor}/calificaciones",
    response_model=CalificacionConductor,
    status_code=status.HTTP_201_CREATED,
    operation_id="calificarConductor",
    dependencies=[Depends(requerir_calificar_conductor)],
)
def calificar_conductor(
    id_conductor: Annotated[UUID, Path()],
    datos: CalificacionConductorRequest,
    caso: Annotated[CalificarConductor, Depends(obtener_caso_calificar_conductor)],
) -> CalificacionConductor:
    calificacion = caso.ejecutar(
        id_conductor=id_conductor,
        id_viaje=datos.id_viaje,
        puntaje=datos.puntaje,
    )
    return calificacion_conductor_desde_dominio(calificacion)


@router.post(
    "/conductores/{id_conductor}/calificaciones-cliente",
    response_model=CalificacionCliente,
    status_code=status.HTTP_201_CREATED,
    operation_id="calificarCliente",
    dependencies=[Depends(requerir_conductor_propio_u_operador)],
)
def calificar_cliente(
    id_conductor: Annotated[UUID, Path()],
    datos: CalificacionClienteRequest,
    caso: Annotated[CalificarCliente, Depends(obtener_caso_calificar_cliente)],
) -> CalificacionCliente:
    calificacion = caso.ejecutar(
        id_conductor=id_conductor,
        id_viaje=datos.id_viaje,
        id_cliente=datos.id_cliente,
        puntaje_cli=datos.puntaje_cli,
        comentario_cli=datos.comentario_cli,
    )
    return calificacion_cliente_desde_dominio(calificacion)
