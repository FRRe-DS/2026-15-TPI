"""Aplicación FastAPI del módulo M3."""

from __future__ import annotations

from collections.abc import AsyncIterator, Sequence
from contextlib import asynccontextmanager

from fastapi import Depends, FastAPI
from fastapi.routing import APIRouter
from redis import Redis

from app.api.configuracion import obtener_configuracion
from app.api.errores import registrar_manejadores
from app.api.integracion_m4 import crear_trabajador_avisos_m4
from app.api.integracion_m6 import crear_consumidor_eventos_m6
from app.api.observabilidad import habilitada
from app.api.rate_limit import RedisRateLimiter
from app.api.routers import (
    calificaciones,
    conductores,
    documentacion,
    estado,
    habilitacion,
    solicitudes,
    vehiculos,
    vehiculos_habilitacion,
)
from app.api.seguridad import requerir_usuario
from app.api.simulacion_movimiento import crear_trabajador_movimiento

# Cada PR del Stack 2 suma sus routers a esta lista.
ROUTERS: tuple[APIRouter, ...] = (
    conductores.router,
    habilitacion.router,
    documentacion.router,
    vehiculos.router,
    vehiculos_habilitacion.router,
    estado.router,
    solicitudes.router,
    calificaciones.router,
)


def crear_app(*, routers: Sequence[APIRouter] | None = None) -> FastAPI:
    """Crea la aplicación con el prefijo, la seguridad y los errores comunes."""

    @asynccontextmanager
    async def lifespan(app: FastAPI) -> AsyncIterator[None]:
        settings = getattr(app.state, "settings", None)
        if settings is None:
            settings = obtener_configuracion()
            app.state.settings = settings
        cliente_redis = Redis.from_url(
            settings.REDIS_URL,
            password=settings.REDIS_PASSWORD.get_secret_value() or None,
            decode_responses=True,
            socket_connect_timeout=1,
            socket_timeout=1,
        )
        app.state.rate_limiter = RedisRateLimiter(
            cliente_redis,
            settings.RATE_LIMIT_HMAC_SECRET.get_secret_value(),
        )
        trabajadores = [
            trabajador
            for trabajador in (
                crear_trabajador_avisos_m4(settings),
                crear_trabajador_movimiento(settings),
                crear_consumidor_eventos_m6(settings),
            )
            if trabajador is not None
        ]
        for trabajador in trabajadores:
            trabajador.iniciar()
        try:
            yield
        finally:
            for trabajador in trabajadores:
                trabajador.detener()
            cliente_redis.close()

    app = FastAPI(
        title="API M3 - Conductores y Vehículos",
        version="3.0.1",
        lifespan=lifespan,
    )
    registrar_manejadores(app)

    @app.get("/salud", include_in_schema=False)
    def salud() -> dict[str, str]:
        """Sonda de salud usada por Docker Compose."""
        return {"estado": "ok"}

    for router in ROUTERS if routers is None else routers:
        app.include_router(
            router,
            prefix="/api/v1",
            dependencies=[Depends(requerir_usuario)],
        )

    if habilitada():
        from app.infraestructura.observabilidad import instrumentar

        instrumentar(app)
    return app


app = crear_app()
