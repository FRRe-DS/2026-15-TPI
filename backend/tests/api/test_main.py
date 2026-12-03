from pathlib import Path
from types import SimpleNamespace
from typing import Annotated, Any

import yaml
from app.api.main import crear_app
from app.api.seguridad import obtener_cliente_jwks, requerir_usuario
from fastapi import APIRouter, Depends
from fastapi.testclient import TestClient

from tests.api.conftest import instalar_limitador_falso

RUTAS_DE_DOCUMENTACION = {
    "/openapi.json",
    "/docs",
    "/docs/oauth2-redirect",
    "/redoc",
}


def _router_protegido() -> APIRouter:
    router = APIRouter()

    @router.get("/protegido")
    def protegido(
        usuario: Annotated[dict[str, Any], Depends(requerir_usuario)],
    ) -> dict[str, bool]:
        return {"ok": True}

    return router


def test_todas_las_rutas_cuelgan_de_api_v1() -> None:
    app = crear_app(routers=[_router_protegido()])

    for camino in app.openapi()["paths"]:
        assert camino.startswith("/api/v1/"), f"Ruta fuera del prefijo: {camino}"


def test_el_prefijo_se_aplica_al_router() -> None:
    app = crear_app(routers=[_router_protegido()])

    assert "/api/v1/protegido" in app.openapi()["paths"]


def test_las_rutas_requieren_autenticacion(
    cliente_jwks: SimpleNamespace,
    entorno: None,
) -> None:
    app = crear_app(routers=[_router_protegido()])
    app.dependency_overrides[obtener_cliente_jwks] = lambda: cliente_jwks
    instalar_limitador_falso(app)

    with TestClient(app) as client:
        respuesta = client.get("/api/v1/protegido")

    assert respuesta.status_code == 401
    assert respuesta.json()["codigo"] == "NO_AUTENTICADO"


def test_salud_y_lifespan_no_requieren_redis_disponible(entorno: None) -> None:
    app = crear_app(routers=[])

    with TestClient(app) as client:
        respuesta = client.get("/salud")

    assert respuesta.status_code == 200
    assert respuesta.json() == {"estado": "ok"}


def test_con_token_valido_la_ruta_responde(
    cliente_jwks: SimpleNamespace,
    entorno: None,
    crear_token,
) -> None:
    app = crear_app(routers=[_router_protegido()])
    app.dependency_overrides[obtener_cliente_jwks] = lambda: cliente_jwks
    instalar_limitador_falso(app)
    token = crear_token(roles=["conductor"])

    with TestClient(app) as client:
        respuesta = client.get(
            "/api/v1/protegido",
            headers={"Authorization": f"Bearer {token}"},
        )

    assert respuesta.status_code == 200


def test_el_openapi_declara_bearer() -> None:
    app = crear_app(routers=[_router_protegido()])

    esquemas = app.openapi()["components"]["securitySchemes"]

    assert esquemas["HTTPBearer"]["scheme"] == "bearer"


def _dependencias_de(dependant) -> set:
    llamadas = set()
    for dependencia in dependant.dependencies:
        llamadas.add(dependencia.call)
        llamadas |= _dependencias_de(dependencia)
    return llamadas


def test_toda_ruta_de_la_api_declara_una_dependencia_de_acceso() -> None:
    # Guarda de regresión: por defecto una ruta solo exige un rol reconocido, que
    # incluye al servicio. Cada ruta debe elegir el patrón de la matriz del contrato.
    from app.api import seguridad
    from app.api.main import ROUTERS
    from fastapi.routing import APIRoute

    de_acceso = {
        seguridad.requerir_operador,
        seguridad.requerir_operador_o_servicio,
        seguridad.requerir_operador_o_conductor,
        seguridad.requerir_conductor_propio_u_operador,
        seguridad.requerir_conductor_propio_operador_o_servicio,
        seguridad.requerir_conductor_propio_operador_servicio_o_m4,
        seguridad.requerir_servicio,
        seguridad.requerir_recibir_ofertas,
        seguridad.requerir_calificar_conductor,
    }
    rutas = [ruta for router in ROUTERS for ruta in router.routes if isinstance(ruta, APIRoute)]

    assert rutas
    sin_acceso = [
        f"{sorted(ruta.methods)} {ruta.path}"
        for ruta in rutas
        if not _dependencias_de(ruta.dependant) & de_acceso
    ]
    assert sin_acceso == []


def test_la_aplicacion_declara_la_version_del_contrato() -> None:
    contrato = Path(__file__).resolve().parents[3] / "docs" / "contract" / "openapi.yaml"
    version_del_contrato = yaml.safe_load(contrato.read_text(encoding="utf-8"))["info"]["version"]

    assert crear_app().version == version_del_contrato
