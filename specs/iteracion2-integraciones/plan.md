# Plan de Implementación: Integraciones de M3 con M4, M5 y M6 (backend)

**Rama**: a crear desde `dev` (propuesta: `docs/spec-integraciones-m5-m6`) | **Fecha**: 2026-11-24 | **Spec**: [spec.md](./spec.md)

**Entrada**: Especificación en `specs/iteracion2-integraciones/spec.md`. Continúa el [backend de la Iteración 2](../iteracion2-backend/plan.md). Contrato de referencia: `docs/contract/openapi.yaml` 2.0.0.

## Resumen

M3 recibe ofertas de M5, registra las calificaciones que manda M6 y consume los endpoints de viaje de M6. Aceptar o rechazar es de M5: **se retira de M3**. Técnicamente:

1. **Contrato 2.1.0 primero**: retira `responderSolicitud` (del contrato y del código) y suma las acciones del viaje.
2. **Endpoints de entrada** (M5 y M6 llaman a M3): oferta de viaje (`POST /conductores/{id}/solicitudes`) y calificación (`POST /conductores/{id}/calificaciones`).
3. **Acciones del viaje** con un puerto `ClienteM6` y un simulado: con el `200` de M6 a finalización o cancelación el conductor vuelve a `DISPONIBLE`; ante cualquier falla, nada cambia y se responde `502`.
4. **Al final**, cuando haya contratos: el adaptador HTTP de M6 y lo pendiente con M5 (cómo se entera M3 de que el conductor aceptó). Hasta entonces los endpoints de M3 se cierran contra puertos y simulados.

La migración, el seed y Keycloak son del grupo de Datos y seguridad ([#123](https://github.com/FRRe-DS/2026-15-TPI/issues/123)); la pantalla es de Frontend y las pruebas de contrato de Testing. Lo que Backend necesita de ellos está en [data-model.md](./data-model.md).

El trabajo se reparte en **6 PRs chicas** contra `dev`, de una sola responsabilidad (ver *Reparto en PRs*).

## Contexto Técnico

**Lenguaje/Versión**: Python 3.12 (uv). Sin cambios.

**Dependencias principales**: FastAPI, Pydantic 2, SQLAlchemy 2 (síncrono), PyJWT. Para llamar a M6 (y a M5 cuando se defina) se usa `httpx2`, que ya está en el grupo `api` de `backend/pyproject.toml` y hoy no se importa en `app/`. **No se agregan dependencias** (decisión 1 de [research.md](./research.md)).

**Almacenamiento**: PostgreSQL 17. Cambia la tabla `solicitud` y se suma `calificacion`: los hace Datos y seguridad.

**Pruebas**: pytest + pytest-cov. Unitarios con repositorios y clientes en memoria; de API con `TestClient`; del adaptador HTTP contra un servidor simulado (`httpx2.MockTransport` o equivalente), sin red; integración de repositorios SQL contra PostgreSQL real, que corre solo en el CI.

**Plataforma objetivo**: Linux en contenedores. Sin cambios.

**Tipo de proyecto**: Servicio web (API REST) en capas con dominio aislado.

**Metas de rendimiento**: M6 con un plazo de 2 s por llamada. Sin otra meta cuantitativa.

**Restricciones**: contrato OpenAPI como fuente de verdad (no se implementa un endpoint que no esté: hay que subir el contrato a 2.1.0 antes de las acciones del viaje); sin secretos en el repo; cobertura sobre el umbral vigente del CI.

**Escala/Alcance**: 2 endpoints nuevos de entrada (contrato 2.0.0), 4 acciones del viaje (contrato 2.1.0), 1 operación que se retira (`responderSolicitud`), 1 entidad nueva (calificación), 1 ampliada (solicitud), 1 puerto de salida (M6).

## Verificación contra la Constitución

*Puerta: pasa antes de la Fase 0. Se vuelve a verificar tras el diseño.*

| Principio | Cómo lo cumple el plan | Estado |
|---|---|---|
| I. TDD | Cada PR empieza por tests que fallan; dominio y casos de uso se testean con fakes, sin servidor ni base | Cumple |
| II. Cobertura | Cada PR mantiene el umbral vigente | Cumple |
| III. Pirámide de tests | Unitarios, de API, de adaptador HTTP y de integración de repositorios; contrato y concurrencia de punta a punta son de Testing | Cumple |
| IV. API-first | La PR 1 actualiza el contrato a 2.1.0 antes de tocar código; ningún endpoint se implementa sin estar en el contrato | Cumple |
| V. Migraciones | El backend no cambia el esquema: lo pide a Datos y seguridad con [data-model.md](./data-model.md) | Cumple |
| VI. Sin secretos | URLs y credenciales de M5 y M6 por variables de entorno con `.env.example` | Cumple |
| VII. Código claro | ruff; un módulo por responsabilidad | Cumple |
| VIII. Paralelización | Las PRs avanzan con fakes sin esperar la migración ni los contratos de M5 y M6 | Cumple |
| IX. Documentación breve | Artefactos en `specs/iteracion2-integraciones/` | Cumple |
| X. Propiedad de datos y modularidad | M3 solo toca sus tablas; a M5 y M6 llega solo por HTTP y por puertos | Cumple |
| XI. Concurrencia | Bloqueo de fila del conductor y unicidad en la base (oferta y calificación) | Cumple |

**Resultado**: sin violaciones. Se reverificó tras el diseño de la Fase 1 y se mantiene.

## Estructura del Proyecto

### Documentación (esta funcionalidad)

```text
specs/iteracion2-integraciones/
├── plan.md              # Este archivo
├── spec.md
├── research.md          # Fase 0: decisiones de diseño
├── data-model.md        # Fase 1: lo que Backend necesita de la base (interfaz con Datos y seguridad)
├── quickstart.md        # Fase 1: cómo probar el flujo de punta a punta
├── contracts/           # Fase 1
│   ├── clientes-externos.md   # puerto hacia M6 y errores
│   └── operaciones.md         # operaciones nuevas o ajustadas del contrato de M3
├── checklists/
│   └── requirements.md
└── tasks.md             # Fase 2 (lo genera /speckit-tasks)
```

### Código fuente afectado

```text
backend/app/
├── dominio/
│   ├── solicitud.py            # campos de la oferta (id_viaje obligatorio, id_solicitud_m5, tipo, origen, destino)
│   ├── calificacion.py         # nuevo
│   ├── conductor.py            # registrar_calificacion
│   ├── disponibilidad.py       # liberar al conductor al terminar o cancelar el viaje
│   └── errores.py              # SolicitudDuplicada, CalificacionDuplicada, M6NoDisponible
├── aplicacion/
│   ├── casos_de_uso/           # crear_solicitud, calificar_conductor, accion_viaje; responder_solicitud se elimina
│   └── puertos/                # cliente_m6, repositorio_calificaciones; repositorio_solicitudes y UnidadDeTrabajo cambian
├── infraestructura/
│   ├── clientes/               # nuevo (PR 5): cliente_m6_http.py
│   └── repositorios/           # sql_calificaciones.py; sql_solicitudes.py cambia
└── api/
    ├── configuracion.py        # M5_URL, M6_URL, timeouts y credenciales
    ├── errores.py              # mapeo de los errores nuevos (409, 502)
    ├── dependencias.py         # proveedores de los casos de uso y de los clientes
    ├── seguridad.py            # dependencia "solo servicio"
    ├── esquemas/               # solicitud ampliada, calificación, acciones del viaje
    └── routers/                # solicitudes.py, calificaciones.py (nuevo), viaje.py (nuevo)

backend/tests/
├── unitarios/                  # dominio, casos de uso (con fakes de M5 y M6)
├── api/                        # routers y matriz de roles
└── integracion/                # repositorios SQL (solo CI)
docs/contract/openapi.yaml      # 2.1.0 en la PR 1
```

**Decisión de estructura**: igual que en el resto del backend. Dominio y casos de uso no importan FastAPI, SQLAlchemy ni `httpx2`; los clientes viven en `infraestructura/clientes/`.

## Reparto en PRs

> **Estado (2026-11-24)**: mientras se decide con M5 y M6 cómo M3 se entera del estado del conductor ([#124](https://github.com/FRRe-DS/2026-15-TPI/issues/124)), `tasks.md` cubre solo las PRs de la oferta de viaje y la calificación recibida (filas 2 y 3 de esta tabla, numeradas como PR 1 y PR 2 en `tasks.md`), que ya están en el contrato 2.0.0. El resto de la tabla (contrato 2.1.0, acciones del viaje y adaptadores) queda como borrador hasta esa decisión.

Todas contra `dev`, con 3 commits cada una (tests, implementación, `docs(specs)`) y la advertencia de ventana en la descripción cuando corresponda. Los adaptadores HTTP quedan al final, cuando haya contratos de M5 y M6.

| PR | Responsabilidad | Historia | Depende de |
|---|---|---|---|
| 1 | **Contrato 2.1.0**: retira `POST /solicitudes/{id}`; suma las 4 acciones del viaje y `M6_NO_DISPONIBLE`; sube `info.version` y la versión de la app; retira `ResponderSolicitud`, su router, sus pruebas y los errores que solo usaba; paridad de rutas | 2 | nada |
| 2 | Oferta de viaje: dominio, `POST` de M5, listado con campos nuevos, rol `servicio` solo para esto | 1 | 1 y la migración de Datos y seguridad (con fakes se avanza antes) |
| 3 | Calificación recibida: dominio, repositorio, `POST` de M6 | 3 | 2 (necesita ofertas `ACEPTADO`) |
| 4 | Acciones del viaje: puerto `ClienteM6` con simulado (por defecto «no disponible»), casos de uso y los 4 endpoints | 5 | 1 y 2 |
| 5 | Adaptador HTTP de M6 (`httpx2`, 2 s, sin reintentos) y su configuración | 5 | 4 y el contrato de M6 |
| 6 | Lo pendiente con M5: cómo M3 pasa la oferta a `ACEPTADO` y al conductor a `OCUPADO` | — | acuerdo con M5 |

La historia 4 (M4 sigue de solo lectura) se cubre con la matriz de roles de las PRs 2 y 3, sin PR propia.

**Aviso de la PR 1**: `frontend/` usa `POST /solicitudes/{id}` para responder ofertas. Hay que avisar en la descripción y acordar con Frontend qué pasa con esa pantalla.

## Seguimiento de complejidad

Sin violaciones de la constitución que justificar.
