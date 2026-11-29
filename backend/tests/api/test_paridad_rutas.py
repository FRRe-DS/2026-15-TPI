from pathlib import Path

from app.api.main import crear_app
from fastapi.testclient import TestClient

from tests.api.conftest import instalar_limitador_falso

CONTRATO = Path(__file__).resolve().parents[3] / "docs" / "contract" / "openapi.yaml"

# Los pares (ruta, método) del alcance implementado y su operationId.
ESPERADOS: dict[tuple[str, str], str] = {
    ("/api/v1/conductores", "post"): "crearConductor",
    ("/api/v1/conductores", "get"): "listarConductores",
    ("/api/v1/conductores/{id_conductor}", "get"): "obtenerConductor",
    (
        "/api/v1/conductores/{id_conductor}/habilitacion",
        "get",
    ): "obtenerHabilitacionConductor",
    (
        "/api/v1/conductores/{id_conductor}/habilitacion",
        "post",
    ): "accionHabilitacionConductor",
    (
        "/api/v1/conductores/{id_conductor}/documentacion",
        "post",
    ): "crearDocumentacionConductor",
    (
        "/api/v1/conductores/{id_conductor}/vehiculos",
        "post",
    ): "crearVehiculo",
    (
        "/api/v1/conductores/{id_conductor}/vehiculos",
        "get",
    ): "listarVehiculos",
    (
        "/api/v1/conductores/{id_conductor}/vehiculos/{id_vehiculo}",
        "get",
    ): "obtenerVehiculo",
    (
        "/api/v1/conductores/{id_conductor}/vehiculos/{id_vehiculo}/habilitacion",
        "post",
    ): "accionHabilitacionVehiculo",
    ("/api/v1/conductores/{id_conductor}/estado", "get"): "obtenerEstadoConductor",
    ("/api/v1/conductores/{id_conductor}/estado", "patch"): "actualizarEstadoConductor",
    ("/api/v1/conductores/{id_conductor}/ubicacion", "get"): "obtenerUbicacionConductor",
    ("/api/v1/conductores/{id_conductor}/solicitudes", "get"): "listarSolicitudesConductor",
    ("/api/v1/solicitudes/ofertas/lotes", "post"): "recibirOfertas",
    (
        "/api/v1/conductores/{id_conductor}/vehiculos/{id_vehiculo}/tipos-servicio",
        "get",
    ): "listarTiposServicioVehiculo",
    (
        "/api/v1/conductores/{id_conductor}/vehiculos/{id_vehiculo}/documentacion",
        "post",
    ): "crearDocumentacionVehiculo",
    ("/api/v1/conductores/{id_conductor}/calificaciones", "post"): "calificarConductor",
    (
        "/api/v1/conductores/{id_conductor}/calificaciones-cliente",
        "post",
    ): "calificarCliente",
}


def _pares_generados() -> dict[tuple[str, str], str]:
    openapi = crear_app().openapi()
    pares: dict[tuple[str, str], str] = {}
    for ruta, operaciones in openapi["paths"].items():
        for metodo, operacion in operaciones.items():
            if metodo.lower() not in {
                "get",
                "put",
                "post",
                "delete",
                "options",
                "head",
                "patch",
                "trace",
            }:
                continue
            pares[(ruta, metodo.lower())] = operacion["operationId"]
    return pares


def test_el_codigo_expone_19_operaciones() -> None:
    assert len(ESPERADOS) == 19
    assert len(set(ESPERADOS.values())) == 19


def test_genera_exactamente_los_pares_del_alcance() -> None:
    assert set(_pares_generados()) == set(ESPERADOS)


def test_los_operation_id_coinciden_con_el_contrato() -> None:
    assert _pares_generados() == ESPERADOS


def test_los_operation_id_existen_en_el_contrato_versionado() -> None:
    texto = CONTRATO.read_text(encoding="utf-8")

    for operation_id in set(ESPERADOS.values()):
        assert f"operationId: {operation_id}" in texto


def test_las_rutas_de_solicitudes_retiradas_ya_no_existen(entorno: None) -> None:
    app = crear_app()
    instalar_limitador_falso(app)
    with TestClient(app) as cliente:
        respuesta_lote_antigua = cliente.post("/api/v1/solicitudes", json={})
        respuesta_respuesta_antigua = cliente.post(
            "/api/v1/solicitudes/00000000-0000-4000-8000-000000000001",
            json={},
        )

    assert respuesta_lote_antigua.status_code == 404
    assert respuesta_respuesta_antigua.status_code == 404
