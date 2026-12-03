"""Reglas del estado operativo del conductor.

Un solo lugar decide cuando un conductor puede quedar `DISPONIBLE`, aplica los cambios
de estado y vehiculo activo. `OCUPADO` lo pide la app despues de aceptar en M5.
"""

from datetime import datetime
from uuid import UUID

from app.dominio.conductor import Conductor, EstadoConductor
from app.dominio.errores import ConductorNoHabilitado, DatosInvalidos, TransicionInvalida
from app.dominio.habilitacion import EstadoHabilitacion
from app.dominio.vehiculo import Vehiculo


class _NoInformado:
    """Marca un argumento no informado, para distinguirlo de `None`."""


NO_INFORMADO = _NoInformado()


def puede_quedar_disponible(conductor: Conductor, vehiculo_activo: Vehiculo | None) -> bool:
    return (
        conductor.habilitacion is EstadoHabilitacion.APROBADA
        and vehiculo_activo is not None
        and vehiculo_activo.habilitacion is EstadoHabilitacion.APROBADA
    )


def liberar_tras_viaje(
    conductor: Conductor, vehiculo_activo: Vehiculo | None, *, ahora: datetime
) -> bool:
    """Saca de `OCUPADO` a quien cerró su viaje. Devuelve si hubo cambio.

    Queda `DISPONIBLE` solo si todavía puede estarlo; si no (por ejemplo, lo suspendieron
    durante el viaje), `CONECTADO`. A quien ya no estaba `OCUPADO` no se le toca el estado.
    """
    if conductor.estado is not EstadoConductor.OCUPADO:
        return False
    conductor.estado = (
        EstadoConductor.DISPONIBLE
        if puede_quedar_disponible(conductor, vehiculo_activo)
        else EstadoConductor.CONECTADO
    )
    conductor.fecha_ultimo_cambio_estado = ahora
    return True


def _normalizar_estado(estado: object) -> EstadoConductor | None:
    """Acepta el enum del dominio o su texto; cualquier otro valor es un dato invalido."""
    if estado is None:
        return None
    try:
        return EstadoConductor(estado)
    except ValueError:
        raise DatosInvalidos(f"Estado de conductor desconocido: {estado!r}") from None


def _verificar_vehiculo(
    conductor: Conductor, vehiculo: Vehiculo | None, id_esperado: UUID | None
) -> None:
    """El vehiculo recibido debe ser el que se pretende dejar activo y ser del conductor."""
    if vehiculo is None:
        return
    if vehiculo.id != id_esperado or vehiculo.id_conductor != conductor.id:
        raise DatosInvalidos("El vehiculo informado no es el vehiculo activo del conductor")


def aplicar_cambio_estado(
    conductor: Conductor,
    vehiculo_activo: Vehiculo | None,
    *,
    estado: EstadoConductor | None = None,
    id_vehiculo_activo: UUID | None | _NoInformado = NO_INFORMADO,
    ahora: datetime,
) -> bool:
    """Aplica un cambio de estado y/o de vehiculo activo. Devuelve si hubo cambio.

    `estado=None` y `id_vehiculo_activo=NO_INFORMADO` significan "no informado": no se
    modifican. `id_vehiculo_activo=None` quita el vehiculo activo.
    """
    estado = _normalizar_estado(estado)
    if estado is EstadoConductor.OCUPADO:
        # Lo pide la app del conductor cuando M5 confirmó la aceptación; M3 no lo verifica.
        # No se consulta habilitación ni se tocan vehículo activo o ubicación: por eso se
        # rechaza pedir otro vehículo activo junto con OCUPADO en vez de ignorarlo.
        if id_vehiculo_activo is not NO_INFORMADO and id_vehiculo_activo != (
            conductor.id_vehiculo_activo
        ):
            raise DatosInvalidos("No se puede cambiar el vehiculo activo al pedir OCUPADO")
        if conductor.estado is EstadoConductor.OCUPADO:
            return False
        if conductor.estado is not EstadoConductor.DISPONIBLE:
            raise TransicionInvalida("Solo se puede pasar a OCUPADO desde DISPONIBLE o OCUPADO")
        conductor.estado = EstadoConductor.OCUPADO
        conductor.fecha_ultimo_cambio_estado = ahora
        return True

    id_anterior = conductor.id_vehiculo_activo
    id_nuevo = id_anterior if id_vehiculo_activo is NO_INFORMADO else id_vehiculo_activo
    _verificar_vehiculo(conductor, vehiculo_activo, id_nuevo)
    cambio_vehiculo = id_nuevo != id_anterior

    if estado is EstadoConductor.DISPONIBLE:
        if id_nuevo is None or not puede_quedar_disponible(conductor, vehiculo_activo):
            raise ConductorNoHabilitado(
                "El conductor necesita habilitacion aprobada y un vehiculo activo aprobado"
            )
        estado_nuevo = EstadoConductor.DISPONIBLE
    elif estado is not None:
        estado_nuevo = estado
    elif (
        conductor.estado is EstadoConductor.DISPONIBLE
        and cambio_vehiculo
        and not puede_quedar_disponible(conductor, vehiculo_activo)
    ):
        estado_nuevo = EstadoConductor.CONECTADO
    else:
        estado_nuevo = conductor.estado

    if estado_nuevo is conductor.estado and not cambio_vehiculo:
        return False

    conductor.estado = estado_nuevo
    conductor.id_vehiculo_activo = id_nuevo
    conductor.fecha_ultimo_cambio_estado = ahora
    return True
