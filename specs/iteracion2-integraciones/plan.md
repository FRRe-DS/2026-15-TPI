# Plan de Implementación: Integraciones de M3 con M2, M4, M5 y M6 (backend)

**Rama**: `docs/spec-integraciones-m5-m6` | **Fecha**: 2026-11-24 | **Reformado**: 2026-11-28 | **Spec**: [spec.md](./spec.md)

**Entrada**: Especificación en `specs/iteracion2-integraciones/spec.md`. Continúa el [backend de la Iteración 2](../iteracion2-backend/plan.md). Contrato de referencia: `docs/contract/openapi.yaml` **3.0.1** (PR #126).

## Resumen

M3 solo **recibe**: no llama a M5, M6 ni M2. El conductor acepta o rechaza en M5 y opera el viaje en M6 desde la app, que después informa el estado a M3. Técnicamente, el código se alinea con el contrato 3.0.1:

1. **Retirar** `responderSolicitud` y aceptar `OCUPADO` por `PATCH` (cierra la deuda que dejó la PR #126).
2. **Ofertas**: `POST /solicitudes/ofertas/lotes` recibe el lote de M5; la oferta cambia de modelo y el listado devuelve los campos nuevos.
3. **Calificación del conductor** (M2) y **calificación del cliente** (app): dos endpoints de solo guardar, idempotentes.

No hay puertos ni clientes HTTP salientes, no se agregan dependencias ni variables de entorno. La migración, el seed y Keycloak son de Datos y seguridad ([#125](https://github.com/FRRe-DS/2026-15-TPI/issues/125), [#123](https://github.com/FRRe-DS/2026-15-TPI/issues/123)); la pantalla, de Frontend. Lo que Backend necesita de ellos está en [data-model.md](./data-model.md).

El trabajo se reparte en **4 PRs** contra `dev`, de una sola responsabilidad y de hasta unas 1500 líneas con tests (ver *Reparto en PRs*).

## Contexto Técnico

**Lenguaje/Versión**: Python 3.12 (uv). Sin cambios.

**Dependencias principales**: FastAPI, Pydantic 2, SQLAlchemy 2 (síncrono), PyJWT. **No se agregan.**

**Almacenamiento**: PostgreSQL 17. Cambia la tabla `solicitud` y se suman `calificacion` y `calificacion_cliente`: los hace Datos y seguridad.

**Pruebas**: pytest + pytest-cov. Unitarios con repositorios en memoria; de API con `TestClient`; integración de repositorios SQL contra PostgreSQL real, solo en el CI. Las pruebas de contrato (`backend/tests/contrato/`) y la paridad de rutas (`backend/tests/api/test_paridad_rutas.py`) ya cubren las operaciones nuevas y hoy tienen deudas marcadas.

**Plataforma objetivo**: Linux en contenedores. Sin cambios.

**Tipo de proyecto**: Servicio web (API REST) en capas con dominio aislado.

**Metas de rendimiento**: sin meta cuantitativa propia; el lote admite hasta 50 ofertas en una sola transacción.

**Restricciones**: contrato OpenAPI como fuente de verdad; sin secretos en el repo; cobertura sobre el umbral vigente del CI.

**Escala/Alcance**: 3 operaciones nuevas (`recibirOfertas`, `calificarConductor`, `calificarCliente`), 1 ajustada (`GET` de solicitudes), 1 con un valor nuevo (`PATCH` con `OCUPADO`), 1 retirada (`responderSolicitud`), 2 entidades nuevas (calificaciones) y 1 rehecha (oferta).

## Verificación contra la Constitución

*Puerta: pasa antes de la Fase 0. Se vuelve a verificar tras el diseño.*

| Principio | Cómo lo cumple el plan | Estado |
|---|---|---|
| I. TDD | Cada PR empieza por tests que fallan; dominio y casos de uso se testean con fakes | Cumple |
| II. Cobertura | Cada PR mantiene el umbral vigente | Cumple |
| III. Pirámide de tests | Unitarios, de API e integración de repositorios; contrato y concurrencia de punta a punta son de Testing | Cumple |
| IV. API-first | El contrato 3.0.1 ya está en la PR #126; el código lo sigue | Cumple |
| V. Migraciones | El backend no cambia el esquema: lo pide a Datos y seguridad con [data-model.md](./data-model.md) | Cumple |
| VI. Sin secretos | No se suman credenciales ni URLs | Cumple |
| VII. Código claro | ruff; un módulo por responsabilidad | Cumple |
| VIII. Paralelización | Las PRs avanzan con fakes sin esperar la migración | Cumple |
| IX. Documentación breve | Artefactos en `specs/iteracion2-integraciones/` | Cumple |
| X. Propiedad de datos y modularidad | M3 solo toca sus tablas; no llama a otros módulos | Cumple |
| XI. Concurrencia | Unicidad en la base (oferta y calificaciones) y bloqueo de la fila del conductor al sumar puntajes | Cumple |

**Resultado**: sin violaciones.

## Estructura del Proyecto

### Documentación (esta funcionalidad)

```text
specs/iteracion2-integraciones/
├── plan.md              # Este archivo
├── spec.md
├── research.md          # Fase 0: decisiones de diseño
├── data-model.md        # Fase 1: lo que Backend necesita de la base (interfaz con Datos y seguridad)
├── quickstart.md        # Fase 1: cómo probar el flujo
├── contracts/
│   └── operaciones.md   # operaciones del contrato 3.0.1 que se implementan
├── checklists/
│   └── requirements.md
└── tasks.md             # Fase 2 (lo genera /speckit-tasks)
```

### Código fuente afectado

```text
backend/app/
├── dominio/
│   ├── solicitud.py            # oferta de M5 (oferta_id, solicitud_id, tipo_vehiculo, coordenadas); sin responder
│   ├── calificacion.py         # nuevo: calificación del conductor y del cliente
│   ├── conductor.py            # registrar_calificacion
│   ├── disponibilidad.py       # transición a OCUPADO (idempotente)
│   └── errores.py              # SolicitudDuplicada, CalificacionDuplicada; se retiran los de responder
├── aplicacion/
│   ├── casos_de_uso/           # recibir_ofertas, calificar_conductor, calificar_cliente; responder_solicitud se elimina
│   └── puertos/                # repositorio_solicitudes cambia; repositorio_calificaciones (nuevo)
├── infraestructura/
│   └── repositorios/           # sql_solicitudes.py cambia; sql_calificaciones.py (nuevo)
└── api/
    ├── errores.py              # mapeo de SOLICITUD_DUPLICADA y CALIFICACION_DUPLICADA (409)
    ├── dependencias.py         # proveedores de los casos de uso
    ├── seguridad.py            # dependencia "solo servicio"
    ├── esquemas/               # lote, oferta, calificaciones
    └── routers/                # solicitudes.py cambia; calificaciones.py (nuevo)

backend/tests/
├── unitarios/                  # dominio y casos de uso (con fakes)
├── api/                        # routers, matriz de roles, paridad de rutas
└── integracion/                # repositorios SQL (solo CI)
```

**Decisión de estructura**: igual que en el resto del backend. Dominio y casos de uso no importan FastAPI ni SQLAlchemy.

## Reparto en PRs

Todas contra `dev`, de una sola responsabilidad y de hasta unas 1500 líneas con tests. Cada PR avisa la ventana que corresponda (por ejemplo, SQL pendiente de la migración).

| PR | Responsabilidad | Historia | Depende de |
|---|---|---|---|
| 1 | **Alinear el código con el contrato**: retirar `responderSolicitud` (caso de uso, router, esquemas, errores, pruebas) y aceptar `OCUPADO` por `PATCH`; sale `RETIRADAS_DEL_CONTRATO` y el `xfail` de `OCUPADO` | 3 y 2.4 | PR #126 mergeada |
| 2 | **Ofertas**: dominio nuevo de la oferta, `POST /solicitudes/ofertas/lotes` (lote idempotente y atómico), listado con `Solicitud`; rol `servicio` solo para esto | 1, 2 | 1; migración de Datos y seguridad para lo SQL (con fakes se avanza antes) |
| 3 | **Calificación del conductor (M2)**: dominio, repositorio, `POST .../calificaciones`, totales en el conductor | 4 | migración para lo SQL |
| 4 | **Calificación del cliente**: dominio, repositorio, `POST .../calificaciones-cliente` | 5 | migración para lo SQL |

La historia 6 (M4 sigue de solo lectura) se cubre con la matriz de roles de las PRs 2 y 3. Las PRs 3 y 4 no dependen entre sí: pueden ir en paralelo, y se juntan en una sola si el diff lo permite.

**Avisos de ventana**: mientras no esté la migración, los repositorios SQL de las PRs 2 a 4 quedan sin probar contra la base real; y `frontend/` sigue usando la ruta retirada hasta que Frontend ajuste la pantalla.

## Seguimiento de complejidad

Sin violaciones de la constitución que justificar.
