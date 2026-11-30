"""SDK opcional: sin inicialización durante migraciones ni cambios en el dominio."""

import logging
import warnings
from atexit import register
from collections.abc import Iterable
from os import getenv

from fastapi import FastAPI
from opentelemetry import metrics, trace
from opentelemetry._logs import set_logger_provider
from opentelemetry.exporter.otlp.proto.http._log_exporter import OTLPLogExporter
from opentelemetry.exporter.otlp.proto.http.metric_exporter import OTLPMetricExporter
from opentelemetry.exporter.otlp.proto.http.trace_exporter import OTLPSpanExporter
from opentelemetry.instrumentation.fastapi import FastAPIInstrumentor
from opentelemetry.instrumentation.psycopg import PsycopgInstrumentor
from opentelemetry.instrumentation.system_metrics import SystemMetricsInstrumentor
from opentelemetry.sdk._logs import LoggerProvider, LoggingHandler
from opentelemetry.sdk._logs.export import BatchLogRecordProcessor
from opentelemetry.sdk.metrics import MeterProvider
from opentelemetry.sdk.metrics.export import PeriodicExportingMetricReader
from opentelemetry.sdk.metrics.view import ExplicitBucketHistogramAggregation, View
from opentelemetry.sdk.resources import Resource
from opentelemetry.sdk.trace import TracerProvider
from opentelemetry.sdk.trace.export import BatchSpanProcessor

from app.api.observabilidad import InicioSolicitud

_configurado = False

# Raíz: logs de la app (app.*). uvicorn: arranque y excepciones ASGI.
# uvicorn.access no se exporta: una línea por request duplica trazas y métricas
# y bajo k6 multiplica el volumen enviado a Loki.
LOGGERS_EXPORTADOS = ("", "uvicorn")
EXCLUIDOS = ("uvicorn.access",)


class _SinAccessLog(logging.Filter):
    """Descarta los excluidos aunque una configuración los haga propagar."""

    def filter(self, record: logging.LogRecord) -> bool:
        return not record.name.startswith(EXCLUIDOS)


class _TraceEnConsola(logging.Filter):
    """Agrega el trace_id activo a la salida de consola (docker logs)."""

    def filter(self, record: logging.LogRecord) -> bool:
        contexto = trace.get_current_span().get_span_context()
        record.otel_trace_id = format(contexto.trace_id, "032x") if contexto.is_valid else "-"
        return True


def conectar_logs(
    proveedor: LoggerProvider, nombres: Iterable[str] = LOGGERS_EXPORTADOS
) -> logging.Handler:
    """Envía los registros de `logging` al LoggerProvider con trace_id y span_id."""
    # 1.45 marca este handler como deprecado en favor de opentelemetry-instrumentation-logging;
    # sigue funcionando y evita sumar dependencias al lock. Migrar al actualizar el SDK.
    with warnings.catch_warnings():
        warnings.simplefilter("ignore", DeprecationWarning)
        handler = LoggingHandler(logger_provider=proveedor)
    handler.addFilter(_SinAccessLog())
    for nombre in nombres:
        logging.getLogger(nombre).addHandler(handler)
    return handler


def _conservar_consola() -> None:
    """Sin handlers propios, Python imprimía WARNING+ por stderr; se mantiene esa salida."""
    raiz = logging.getLogger()
    if any(isinstance(h, logging.StreamHandler) for h in raiz.handlers):
        return
    consola = logging.StreamHandler()
    consola.addFilter(_TraceEnConsola())
    consola.setFormatter(
        logging.Formatter(
            "%(asctime)s %(levelname)s %(name)s [trace_id=%(otel_trace_id)s] %(message)s"
        )
    )
    raiz.addHandler(consola)


def instrumentar(app: FastAPI) -> None:
    global _configurado
    if not _configurado:
        resource = Resource.create(
            {
                "service.name": getenv("OTEL_SERVICE_NAME", "m3-conductores-grupo15"),
                "service.namespace": "utn-frre",
                "deployment.environment.name": "local",
            }
        )
        trazas = TracerProvider(resource=resource)
        trazas.add_span_processor(BatchSpanProcessor(OTLPSpanExporter()))
        metricas = MeterProvider(
            resource=resource,
            metric_readers=[
                PeriodicExportingMetricReader(OTLPMetricExporter(), export_interval_millis=30000)
            ],
            views=[
                View(
                    instrument_name="m3.driver.*.duration",
                    aggregation=ExplicitBucketHistogramAggregation(
                        boundaries=[0.001, 0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10]
                    ),
                )
            ],
        )
        logs = LoggerProvider(resource=resource)
        logs.add_log_record_processor(BatchLogRecordProcessor(OTLPLogExporter()))
        trace.set_tracer_provider(trazas)
        metrics.set_meter_provider(metricas)
        set_logger_provider(logs)
        # Primero OTLP y después consola: el filtro de consola no llega como atributo a Loki.
        conectar_logs(logs)
        _conservar_consola()
        PsycopgInstrumentor().instrument(tracer_provider=trazas, meter_provider=metricas)
        SystemMetricsInstrumentor(
            config={
                "process.cpu.time": ["user", "system"],
                "process.cpu.utilization": None,
                "process.memory.usage": None,
            }
        ).instrument(meter_provider=metricas)
        register(trazas.shutdown)
        register(metricas.shutdown)
        register(logs.shutdown)
        _configurado = True
    app.add_middleware(InicioSolicitud)
    FastAPIInstrumentor.instrument_app(app)
