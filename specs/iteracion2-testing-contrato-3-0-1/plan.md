# Plan de implementación: Cierre de la verificación del contrato 3.0.1

**Rama**: `test/cobertura-contrato-3-0-1` | **Fecha**: 2026-11-29 | **Spec**: [spec.md](./spec.md)

**Entrada**: Especificación de [cierre de la verificación del contrato 3.0.1](./spec.md).

## Resumen

Completar la verificación de lo que entró en `dev` con las PRs #128, #129, #132 y #133. El backend ya tiene cobertura unitaria y de API amplia; el trabajo pendiente es demostrar el contrato exacto de 19 operaciones, ejercitar las escrituras nuevas contra PostgreSQL real, cubrir concurrencia y repetir el camino feliz con Keycloak. El ajuste del frontend queda a cargo del grupo Frontend.

No se agregan reglas de negocio ni migraciones. La única modificación productiva prevista es la del YAML del contrato (ejemplos y catálogo de errores). Todo lo demás son pruebas.

El esfuerzo se reparte en cuatro acciones con un máximo de cinco tareas cada una: contrato, integración PostgreSQL, concurrencia y E2E.

## Contexto técnico

**Lenguaje/versión**: Python 3.12 con `uv`.

**Backend**: FastAPI, SQLAlchemy síncrono, PostgreSQL 17.11, Alembic (`0002`–`0004`), PyJWT, `openapi-core`.

**Contrato**: `docs/contract/openapi.yaml` versión `3.0.1`, 15 paths y 19 operaciones.

**Pruebas**: pytest, `pytest-cov`, Testcontainers/PostgreSQL para integración, `openapi-core` para contrato.

**Plataforma objetivo**: Linux en GitHub Actions; Docker disponible para integración y E2E.

**CI**: jobs existentes `contrato`, `test` y `entorno`. No se crean jobs paralelos.

## Verificación de constitución

Fuente: [`docs/constitucion.md`](../../docs/constitucion.md), versión 1.0.0.

| Principio | Decisión de diseño | Resultado |
|---|---|---|
| I. TDD no negociable | Cada acción arranca con una tarea Red que se confirma fallando; el Green es mínimo. | Cumple |
| II. Cobertura | No se baja el umbral vigente de `ci.yml`; las pruebas nuevas suman cobertura sobre `app`. | Cumple |
| III. Pirámide | Unitarios ya existentes; integración HTTP→PostgreSQL; contrato OpenAPI; E2E con Compose y Keycloak real. | Cumple |
| IV. API-first | El contrato es la fuente: se compara el conjunto exacto y se validan las respuestas reales. | Cumple |
| V. Migraciones | No se crean ni modifican migraciones. | Cumple |
| VI. Sin secretos/versiones | Tokens reales solo en E2E; credenciales por entorno; imágenes y acciones con versión fija. | Cumple |
| VII. Código claro | Pruebas con nombres de comportamiento, fixtures existentes y sin lógica duplicada. | Cumple |
| VIII. Trabajo en paralelo | Contrato e integración pueden avanzar en paralelo; concurrencia depende de PostgreSQL; E2E depende del Compose. | Cumple |
| IX. Documentación breve | `quickstart.md` con comandos reales y `research.md` con las decisiones. | Cumple |
| X. Propiedad de datos | M3 solo usa su PostgreSQL; M5 y M2 se representan con tokens y payloads, no con sus tablas. | Cumple |
| XI. Concurrencia | Barreras de inicio y aserciones exactas sobre filas y totales; sin `sleep` para inducir carreras. | Cumple |

**Resultado de gate**: cumplido. No hay conflicto entre las pruebas propuestas y los principios; el único cambio productivo es el YAML del contrato. El ajuste del frontend es del grupo Frontend.

## Reparto con Backend, Datos y Frontend

| Qué | Dueño | Testing hace |
|---|---|---|
| Reglas de negocio de calificaciones, ofertas y `OCUPADO` | Backend (#128, #129) | No las repite; reporta defectos con su test Red |
| Migraciones `0002`–`0004`, modelos, seed y cuenta `servicio` | Datos y seguridad (#128) | Las consume; no las modifica |
| Ajuste de `/solicitudes` y envío de `OCUPADO` | Frontend | Lo reporta como dependencia; no lo implementa ni lo prueba |
| Contrato exacto, integración PostgreSQL, concurrencia y E2E | Testing | Es su aporte propio |
| Jobs de CI | Testing (CI) | Extiende los existentes; no crea jobs nuevos |

## Cobertura por operación nueva

| Operación | Contrato | Integración PG | Concurrencia | E2E |
|---|---|---|---|---|
| `POST /solicitudes/ofertas/lotes` | T901–T904 | T906 | T909 | T912, T914 |
| `POST /conductores/{id}/calificaciones` | T901–T904 | T907 | T910 | T912, T914 |
| `POST /conductores/{id}/calificaciones-cliente` | T901–T904 | T908 | — | T913, T914 |
| `PATCH /conductores/{id}/estado` (`OCUPADO`) | T902 | Ya cubierto por #129 | T911 | T913 |
| `GET` de estado y ubicación (lectura de `servicio`) | T901 | — | — | T912 |

## Estructura del proyecto

### Documentación de esta funcionalidad

```text
specs/iteracion2-testing-contrato-3-0-1/
├── spec.md
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
├── contracts/
│   ├── contrato-3-0-1.md
│   └── integraciones-modulos.md
└── checklists/
    └── requirements.md
```

### Archivos de prueba previstos

```text
backend/tests/
├── contrato/
│   └── test_openapi_ejemplos.py              # T901–T904
├── api/
│   ├── test_paridad_rutas.py                 # T905
│   └── test_main.py                          # T905
├── integracion/
│   ├── solicitudes/
│   │   └── test_ofertas_pg.py                # T906
│   ├── calificaciones/
│   │   └── test_calificaciones_pg.py         # T907–T908
│   └── concurrencia/
│       ├── test_ofertas_concurrentes.py      # T909
│       ├── test_calificaciones_concurrentes.py # T910
│       └── test_estado_concurrente.py        # T911
└── e2e/
    ├── test_flujo_servicio.py                # T912
    ├── test_flujo_conductor.py               # T913
    └── test_roles_servicio.py                # T914 (extender)
```

**No se toca** `backend/app/`, `frontend/` ni `infra/migraciones/`. Si una prueba revela un defecto de Backend, se documenta y se corrige en Backend con su propio ciclo. El ajuste del frontend se reporta al grupo Frontend.

## Estrategia de verificación

1. **Contrato exacto**: cargar el YAML y comparar el conjunto de operaciones contra una lista canónica de 19; verificar versión, rutas retiradas, ejemplos y catálogo de errores. Validar respuestas reales con `openapi-core`.
2. **Integración HTTP→PostgreSQL**: usar el `conftest.py` de integración y el seed; cada prueba crea sus propias ofertas y calificaciones con UUID únicos. Verificar respuestas HTTP y filas persistidas.
3. **Concurrencia**: dos clientes HTTP independientes, barrera de inicio, sin `sleep`; aserciones exactas sobre cantidad de filas y totales.
4. **E2E**: levantar el Compose, obtener tokens por OIDC del realm `m3`, ejecutar el camino feliz y las denegaciones. Sin skips.
5. **CI**: `contrato` corre T901–T905; `test` corre T906–T911; `entorno` corre T912–T914. Todos sin `allow-failure`.

**Fuera de alcance — Frontend**: el grupo Frontend ajusta la pantalla y el cliente de API; Testing solo reporta la ruta retirada como dependencia.

## Complejidad

La complejidad está en la concurrencia y en el E2E, no en el volumen de código. Las pruebas de concurrencia necesitan datos aislados y aserciones deterministas; el E2E depende del Compose y de Keycloak. El resto son pruebas de contrato e integración sobre infraestructura ya existente. No se introduce infraestructura nueva ni se amplía el alcance funcional.
