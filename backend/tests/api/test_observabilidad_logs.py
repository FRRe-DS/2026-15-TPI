"""Los logs de `logging` se exportan por OTLP con severidad y la traza de la solicitud."""

import logging

import pytest

# El SDK y los instrumentadores están en el grupo `observability` (CI usa --all-groups).
sdk_logs = pytest.importorskip("opentelemetry.sdk._logs")
sdk_logs_export = pytest.importorskip("opentelemetry.sdk._logs.export")
sdk_trace = pytest.importorskip("opentelemetry.sdk.trace")
obs = pytest.importorskip("app.infraestructura.observabilidad")

NOMBRE = "test.observabilidad.logs"


@pytest.fixture
def exportados():
    exportador = sdk_logs_export.InMemoryLogRecordExporter()
    proveedor = sdk_logs.LoggerProvider()
    proveedor.add_log_record_processor(sdk_logs_export.SimpleLogRecordProcessor(exportador))
    logger = logging.getLogger(NOMBRE)
    logger.setLevel(logging.INFO)
    handler = obs.conectar_logs(proveedor, nombres=(NOMBRE,))
    try:
        yield logger, exportador
    finally:
        logger.removeHandler(handler)
        proveedor.shutdown()


def test_warning_dentro_de_un_span_lleva_su_trace_id(exportados):
    logger, exportador = exportados
    tracer = sdk_trace.TracerProvider().get_tracer("test")
    with tracer.start_as_current_span("solicitud") as span:
        logger.warning("Redis no disponible (%s)", "ConnectionError")

    [registro] = exportador.get_finished_logs()
    assert registro.log_record.severity_text == "WARN"
    assert registro.log_record.body == "Redis no disponible (ConnectionError)"
    assert registro.log_record.trace_id == span.get_span_context().trace_id
    assert registro.log_record.span_id == span.get_span_context().span_id


def test_excepcion_exporta_tipo_y_stacktrace(exportados):
    logger, exportador = exportados
    try:
        raise RuntimeError("commit fallido")
    except RuntimeError:
        logger.exception("Error inesperado al procesar la solicitud")

    [registro] = exportador.get_finished_logs()
    assert registro.log_record.severity_text == "ERROR"
    atributos = registro.log_record.attributes
    assert atributos["exception.type"] == "RuntimeError"
    assert "commit fallido" in atributos["exception.stacktrace"]


def test_no_exporta_access_log_de_uvicorn(exportados):
    logger, exportador = exportados
    acceso = logging.getLogger(f"{NOMBRE}.acceso")
    with pytest.MonkeyPatch.context() as patch:
        patch.setattr(obs, "EXCLUIDOS", (acceso.name,))
        acceso.warning("GET /salud 200")
        logger.warning("visible")
    assert [r.log_record.body for r in exportador.get_finished_logs()] == ["visible"]
    assert "uvicorn.access" in obs.EXCLUIDOS
