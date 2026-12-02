"""Politica pura de acceso, sin dependencias de FastAPI ni de JWT.

Traduce la matriz de `specs/iteracion2-backend/contracts/token-jwt.md` a dos
verificaciones: una para operaciones sobre un conductor concreto (donde el rol
`conductor` queda limitado a su propio id) y otra para operaciones sin id de conductor.
"""

from collections.abc import Collection
from dataclasses import dataclass, field
from uuid import UUID

from app.dominio.errores import AccesoProhibido, RolNoAutorizado

ROL_OPERADOR = "operador"
ROL_CONDUCTOR = "conductor"
ROL_SERVICIO = "servicio"

# Roles del realm compartido de M1 (`ds-2026-realm`). Cada backend de módulo
# tiene el suyo; M3 acepta el rol del módulo que llama y conserva `servicio`
# para el entorno local.
ROL_M1_CLIENTES = "clientes-be"
ROL_M1_CONDUCTORES = "conductores-be"
ROL_M1_UBICACION = "ubicacion-be"
ROL_M1_SOLICITUD = "solicitud-be"

ROLES_M1 = frozenset({ROL_M1_CLIENTES, ROL_M1_CONDUCTORES, ROL_M1_UBICACION, ROL_M1_SOLICITUD})

ROLES_LISTAR_CONDUCTORES = frozenset({ROL_OPERADOR, ROL_SERVICIO, ROL_M1_UBICACION})
ROLES_ALTA_CONDUCTOR = frozenset({ROL_OPERADOR, ROL_CONDUCTOR})
# Lecturas generales: habilitación, vehículos y tipos de servicio. M4 no entra.
ROLES_LECTURA_CONDUCTOR = frozenset({ROL_OPERADOR, ROL_CONDUCTOR, ROL_SERVICIO})
# Lecturas que sí puede hacer M4: detalle, estado y ubicación.
ROLES_LECTURA_CONDUCTOR_M4 = ROLES_LECTURA_CONDUCTOR | {ROL_M1_UBICACION}
ROLES_ESCRITURA_CONDUCTOR = frozenset({ROL_OPERADOR, ROL_CONDUCTOR})
ROLES_SOLO_OPERADOR = frozenset({ROL_OPERADOR})
ROLES_SOLO_SERVICIO = frozenset({ROL_SERVICIO})
ROLES_RECIBIR_OFERTAS = frozenset({ROL_SERVICIO, ROL_M1_SOLICITUD})
ROLES_CALIFICAR_CONDUCTOR = frozenset({ROL_SERVICIO, ROL_M1_CLIENTES})

# Roles que pueden operar sobre cualquier conductor (sin comparar el id del token).
ROLES_SIN_RESTRICCION = frozenset({ROL_OPERADOR, ROL_SERVICIO, ROL_M1_UBICACION})


@dataclass(frozen=True)
class Identidad:
    roles: frozenset[str] = field(default_factory=frozenset)
    id_conductor: UUID | None = None
    id_operador: UUID | None = None

    def __post_init__(self) -> None:
        object.__setattr__(self, "roles", frozenset(self.roles))


def verificar_acceso(
    identidad: Identidad,
    id_conductor_recurso: UUID,
    admite: Collection[str],
) -> None:
    """Autoriza una operacion sobre el conductor `id_conductor_recurso`.

    El operador, el servicio y el backend de M4 (`ubicacion-be`) no tienen restriccion
    por conductor. El conductor solo pasa sobre su propio id y necesita un
    `id_conductor` UUID en el token.
    """
    if any(rol in identidad.roles and rol in admite for rol in ROLES_SIN_RESTRICCION):
        return
    if ROL_CONDUCTOR in identidad.roles and ROL_CONDUCTOR in admite:
        _exigir_conductor_propio(identidad.id_conductor, id_conductor_recurso)
        return
    raise RolNoAutorizado("El rol del token no permite esta operacion")


def verificar_rol(identidad: Identidad, admite: Collection[str]) -> None:
    """Autoriza una operacion que no depende de un conductor concreto."""
    if any(rol in admite for rol in identidad.roles):
        return
    raise RolNoAutorizado("El rol del token no permite esta operacion")


def _exigir_conductor_propio(
    id_conductor: UUID | None,
    id_conductor_recurso: UUID,
) -> None:
    if not isinstance(id_conductor, UUID):
        raise AccesoProhibido("El token del conductor no trae un id_conductor UUID")
    if id_conductor != id_conductor_recurso:
        raise AccesoProhibido("El conductor solo puede operar sobre sus propios datos")
