"""Validación local de los JWT emitidos por Keycloak."""

from __future__ import annotations

from functools import lru_cache
from typing import Annotated, Any
from uuid import UUID

import jwt
from fastapi import Depends, Path, Request
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from jwt import PyJWKClient, PyJWKClientError

from app.api.configuracion import Settings, obtener_configuracion
from app.api.errores import (
    no_autenticado,
    servicio_temporalmente_no_disponible,
    sin_permisos,
)
from app.api.ip_cliente import obtener_ip_cliente
from app.api.rate_limit import Limitador
from app.aplicacion.politicas.acceso import (
    ROL_CONDUCTOR,
    ROL_OPERADOR,
    ROL_SERVICIO,
    ROLES_ALTA_CONDUCTOR,
    ROLES_CALIFICAR_CONDUCTOR,
    ROLES_ESCRITURA_CONDUCTOR,
    ROLES_LECTURA_CONDUCTOR,
    ROLES_LECTURA_CONDUCTOR_M4,
    ROLES_LISTAR_CONDUCTORES,
    ROLES_M1,
    ROLES_RECIBIR_OFERTAS,
    ROLES_SOLO_SERVICIO,
    Identidad,
    verificar_acceso,
    verificar_rol,
)

bearer_scheme = HTTPBearer(auto_error=False)

ROLES_VALIDOS = {ROL_CONDUCTOR, ROL_OPERADOR, ROL_SERVICIO} | ROLES_M1


@lru_cache(maxsize=8)
def _crear_cliente_jwks(url: str) -> PyJWKClient:
    """Crea un cliente JWKS con caché de claves."""
    return PyJWKClient(
        url,
        cache_jwk_set=True,
        lifespan=300,
        cache_keys=True,
        max_cached_keys=16,
        timeout=5,
    )


def obtener_cliente_jwks(
    settings: Annotated[Settings, Depends(obtener_configuracion)],
) -> PyJWKClient:
    """Obtiene el cliente JWKS correspondiente al realm configurado."""
    url = (
        f"{settings.KEYCLOAK_URL.rstrip('/')}"
        f"/realms/{settings.KEYCLOAK_REALM}"
        "/protocol/openid-connect/certs"
    )
    return _crear_cliente_jwks(url)


def obtener_rate_limiter(request: Request) -> Limitador:
    """Obtiene el limitador creado durante el ciclo de vida de la aplicación."""
    limitador = getattr(request.app.state, "rate_limiter", None)
    if limitador is None or not callable(getattr(limitador, "verificar", None)):
        raise servicio_temporalmente_no_disponible()
    return limitador


def _limitar_autenticacion_invalida(
    rate_limiter: Limitador,
    settings: Settings,
    identidad_ip: str,
) -> None:
    rate_limiter.verificar(
        scope="auth-invalida",
        identidad=identidad_ip,
        limite=settings.RATE_LIMIT_AUTH_INVALIDA_REQUESTS,
        ventana_segundos=settings.RATE_LIMIT_WINDOW_SECONDS,
    )


# El realm compartido de M1 define los roles de usuario en mayúscula; M3 los usa en minúscula.
# `SERVICIO` no se mapea: M2 y M5 lo traen junto a su rol `*-be` y no deben recibir el acceso
# del `servicio` local (que puede enviar ofertas y calificar a la vez).
ALIAS_DE_ROLES_DEL_REALM = {
    "CONDUCTOR": ROL_CONDUCTOR,
    "OPERADOR": ROL_OPERADOR,
}


def _roles_del_payload(payload: dict[str, Any]) -> list[Any] | None:
    """Roles del token: `realm_access.roles` (usuarios) y `roles` (módulos de M1).

    Los tokens `client_credentials` de M1 traen los roles `*-be` en `roles`, de primer
    nivel; los de usuario, en `realm_access.roles`. Devuelve `None` si ninguno de los
    dos claims tiene el formato esperado.
    """
    realm_access = payload.get("realm_access")
    desde_realm = realm_access.get("roles") if isinstance(realm_access, dict) else None
    de_primer_nivel = payload.get("roles")
    listas = [lista for lista in (desde_realm, de_primer_nivel) if isinstance(lista, list)]
    if not listas:
        return None
    return [
        ALIAS_DE_ROLES_DEL_REALM.get(rol, rol) if isinstance(rol, str) else rol
        for lista in listas
        for rol in lista
    ]


def requerir_usuario(
    request: Request,
    credentials: Annotated[
        HTTPAuthorizationCredentials | None,
        Depends(bearer_scheme),
    ],
    settings: Annotated[Settings, Depends(obtener_configuracion)],
    jwks: Annotated[PyJWKClient, Depends(obtener_cliente_jwks)],
    rate_limiter: Annotated[Limitador, Depends(obtener_rate_limiter)],
) -> dict[str, Any]:
    """Valida el JWT y exige al menos un rol reconocido."""
    identidad_ip = obtener_ip_cliente(request, settings)
    if credentials is None:
        rate_limiter.verificar(
            scope="ip",
            identidad=identidad_ip,
            limite=settings.RATE_LIMIT_ANON_REQUESTS,
            ventana_segundos=settings.RATE_LIMIT_WINDOW_SECONDS,
        )
        raise no_autenticado()

    token = credentials.credentials
    rate_limiter.verificar(
        scope="preauth-ip",
        identidad=identidad_ip,
        limite=settings.RATE_LIMIT_PREAUTH_REQUESTS,
        ventana_segundos=settings.RATE_LIMIT_WINDOW_SECONDS,
    )
    url_publica = settings.KEYCLOAK_PUBLIC_URL or settings.KEYCLOAK_URL
    emisor = f"{url_publica.rstrip('/')}/realms/{settings.KEYCLOAK_REALM}"

    try:
        signing_key = jwks.get_signing_key_from_jwt(token)
        payload = jwt.decode(
            token,
            signing_key.key,
            algorithms=["RS256"],
            issuer=emisor,
            # El realm de M1 arma `aud` según los scopes de cada grupo; el cliente que
            # emitió el token se valida con `azp`, que no depende de esos scopes.
            options={"require": ["exp", "iss", "azp"], "verify_aud": False},
        )
    except (jwt.PyJWTError, PyJWKClientError, ValueError, TypeError):
        _limitar_autenticacion_invalida(rate_limiter, settings, identidad_ip)
        raise no_autenticado() from None

    cliente = payload.get("azp")
    if not isinstance(cliente, str) or cliente not in settings.clientes_jwt_permitidos:
        _limitar_autenticacion_invalida(rate_limiter, settings, identidad_ip)
        raise no_autenticado()

    issuer = payload.get("iss")
    sujeto = payload.get("sub")
    if not isinstance(issuer, str) or not issuer.strip():
        _limitar_autenticacion_invalida(rate_limiter, settings, identidad_ip)
        raise no_autenticado()
    if not isinstance(sujeto, str) or not sujeto.strip():
        _limitar_autenticacion_invalida(rate_limiter, settings, identidad_ip)
        raise no_autenticado()

    rate_limiter.verificar(
        scope="jwt",
        identidad=f"{issuer}\0{sujeto}",
        limite=settings.RATE_LIMIT_AUTH_REQUESTS,
        ventana_segundos=settings.RATE_LIMIT_WINDOW_SECONDS,
    )

    roles = _roles_del_payload(payload)
    if roles is None:
        raise sin_permisos("El usuario no tiene roles válidos")

    if not any(isinstance(rol, str) and rol in ROLES_VALIDOS for rol in roles):
        raise sin_permisos("El usuario no tiene un rol autorizado")

    return payload


def requerir_operador(
    usuario: Annotated[dict[str, Any], Depends(requerir_usuario)],
) -> dict[str, Any]:
    """Exige el rol operador y un ``id_operador`` UUID."""
    roles = _roles_del_payload(usuario) or []
    if "operador" not in roles:
        raise sin_permisos("Se requiere el rol operador para esta acción")

    id_operador = usuario.get("id_operador")
    if _uuid_o_none(id_operador) is None:
        raise sin_permisos("El operador debe tener un id_operador UUID")

    return usuario


def _uuid_o_none(valor: Any) -> UUID | None:
    """Interpreta un claim como UUID; cualquier otro valor se descarta."""
    if not isinstance(valor, str):
        return None
    try:
        return UUID(valor)
    except ValueError:
        return None


def identidad_del_payload(payload: dict[str, Any]) -> Identidad:
    """Construye la identidad con los roles reconocidos y los ids UUID."""
    roles = _roles_del_payload(payload) or []
    return Identidad(
        roles=frozenset(rol for rol in roles if isinstance(rol, str) and rol in ROLES_VALIDOS),
        id_conductor=_uuid_o_none(payload.get("id_conductor")),
        id_operador=_uuid_o_none(payload.get("id_operador")),
    )


def requerir_identidad(
    usuario: Annotated[dict[str, Any], Depends(requerir_usuario)],
) -> Identidad:
    """Valida el token y entrega la identidad de quien llama."""
    return identidad_del_payload(usuario)


def requerir_operador_o_servicio(
    identidad: Annotated[Identidad, Depends(requerir_identidad)],
) -> Identidad:
    """Operaciones sin conductor concreto: solo operador o servicio."""
    verificar_rol(identidad, ROLES_LISTAR_CONDUCTORES)
    return identidad


def requerir_operador_o_conductor(
    identidad: Annotated[Identidad, Depends(requerir_identidad)],
) -> Identidad:
    """Operaciones sin id de conductor en la ruta: el alta (1) es solo de operador."""
    verificar_rol(identidad, ROLES_ALTA_CONDUCTOR)
    return identidad


def requerir_conductor_propio_u_operador(
    id_conductor: Annotated[UUID, Path()],
    identidad: Annotated[Identidad, Depends(requerir_identidad)],
) -> Identidad:
    """Escrituras sobre un conductor: operador, o el conductor sobre sí mismo."""
    verificar_acceso(identidad, id_conductor, ROLES_ESCRITURA_CONDUCTOR)
    return identidad


def requerir_conductor_propio_operador_o_servicio(
    id_conductor: Annotated[UUID, Path()],
    identidad: Annotated[Identidad, Depends(requerir_identidad)],
) -> Identidad:
    """Lecturas generales: operador, servicio o el propio conductor.

    No incluye a M4 (`ubicacion-be`): habilitación, vehículos y tipos de servicio
    quedan fuera de su alcance.
    """
    verificar_acceso(identidad, id_conductor, ROLES_LECTURA_CONDUCTOR)
    return identidad


def requerir_conductor_propio_operador_servicio_o_m4(
    id_conductor: Annotated[UUID, Path()],
    identidad: Annotated[Identidad, Depends(requerir_identidad)],
) -> Identidad:
    """Lecturas que también puede hacer M4: detalle, estado y ubicación."""
    verificar_acceso(identidad, id_conductor, ROLES_LECTURA_CONDUCTOR_M4)
    return identidad


def requerir_servicio(
    identidad: Annotated[Identidad, Depends(requerir_identidad)],
) -> Identidad:
    """Operaciones internas invocadas por los otros módulos con el rol servicio.

    Se conserva para el entorno local. En la integración con M1 se usan
    `requerir_recibir_ofertas` y `requerir_calificar_conductor`, que aceptan el rol
    del módulo que llama.
    """
    verificar_rol(identidad, ROLES_SOLO_SERVICIO)
    return identidad


def requerir_recibir_ofertas(
    identidad: Annotated[Identidad, Depends(requerir_identidad)],
) -> Identidad:
    """POST /solicitudes/ofertas/lotes: servicio local o backend de M5."""
    verificar_rol(identidad, ROLES_RECIBIR_OFERTAS)
    return identidad


def requerir_calificar_conductor(
    identidad: Annotated[Identidad, Depends(requerir_identidad)],
) -> Identidad:
    """POST /conductores/{id}/calificaciones: servicio local o backend de M2."""
    verificar_rol(identidad, ROLES_CALIFICAR_CONDUCTOR)
    return identidad
