# CI, Reportes de Cobertura y Pruebas E2E — M3 (Grupo 15)

Documentación técnica de la automatización de pruebas, generación de reportes y validación End-to-End (E2E) en GitHub Actions para el Módulo 3 (Conductores y Vehículos).

---

## 1. Arquitectura del Pipeline de CI ([.github/workflows/ci.yml](../.github/workflows/ci.yml))

El workflow `CI` se ejecuta automáticamente en cada `pull_request`, en `push` a las ramas `dev` y `main`, y de forma manual mediante `workflow_dispatch`.

| Job | Qué valida | Reportes y artefactos generados |
|---|---|---|
| `lint` | Lint y formato Python (`ruff check` / `ruff format --check`) | Salida en consola de Actions |
| `contrato` | Validación de `docs/contract/openapi.yaml` y tests en `backend/tests/contrato/` | `reportes-contrato`: `junit-contrato.xml`, `contrato.log` |
| `test` | Tests unitarios, API, integración PostgreSQL (Testcontainers), infraestructura y concurrencia (`--ignore=tests/e2e`, umbral de cobertura >= 65 %) | `reportes-backend`: `junit-backend.xml`, `coverage.xml`, `coverage.json`, `htmlcov/`, `test.log` |
| `entorno` | Levanta stack completo con Docker Compose (`postgres`, `keycloak`, `redis`, `migraciones`, `seed`, `api`, `frontend`), ejecuta `tests/e2e` y el script de humo `humo.sh` | `reportes-e2e`: `junit-e2e.xml`, `e2e.log`, `humo.log` (y `compose-logs.txt` ante fallo) |
| `frontend` | ESLint, Vitest + cobertura V8 (`@vitest/coverage-v8`) y `next build` | `reportes-frontend`: `junit-frontend.xml`, `vitest-results.json`, `vitest.log`, `coverage/` (`lcov`, `html`, `json-summary`) |
| `ci` | Gate agregador que verifica que todos los jobs anteriores finalizaron sin fallos | Bloquea `publicar` si algún job falla |

Cada job de pruebas ejecuta `.github/scripts/resumen_ci.py` con `if: always()` para publicar tablas de resultados y cobertura directamente en el **Job Summary** (`$GITHUB_STEP_SUMMARY`) de GitHub Actions y sube sus artefactos incluso cuando algún test falla.

---

## 2. Reportes y Cobertura Locales

### Backend (`pytest` + `pytest-cov`)

Desde `backend/`:

```bash
uv sync --frozen --all-groups
uv run pytest --ignore=tests/e2e --strict-config --strict-markers \
  --junitxml=reports/junit-backend.xml \
  --cov=app --cov-report=term-missing \
  --cov-report=xml:reports/coverage.xml \
  --cov-report=html:reports/htmlcov \
  --cov-report=json:reports/coverage.json \
  --cov-fail-under=65 -rs
```

La configuración de `backend/.coveragerc` activa cobertura de sentencias y ramas (`branch = True`) sobre `app/` con un umbral mínimo de 65 %.

### Frontend (`Vitest` + `@vitest/coverage-v8`)

Desde `frontend/`:

```bash
npm ci
npm run test:report
```

Esto ejecuta Vitest con los reporters `default`, `junit` y `json`, y genera cobertura V8 en `frontend/reports/coverage/` (`text`, `html`, `lcov` y `json-summary`) excluyendo archivos de test y mocks.

---

## 3. Pruebas End-to-End (E2E) en Entorno Controlado

Las pruebas E2E validan el sistema real de punta a punta sin mocks de aplicación ni tokens firmados artificialmente.

### Entorno controlado utilizado

1. **Orquestación**: `.github/scripts/humo.sh --preparar` levanta `docker-compose.yml` con `.env` generado dinámicamente en CI.
2. **Servicios reales**:
   - **PostgreSQL 17.11**: bases separadas `m3` y `keycloak`.
   - **Alembic + Seed**: `migraciones` crea el esquema y `seed` carga datos iniciales idempotentes (incluyendo al conductor `a1f3c5d7-2b4e-4f60-8a91-3c5e7d9f0001`).
   - **Keycloak 26.8.1**: importa `infra/keycloak/realm-m3.json` y emite JWT reales vía OIDC *password grant* para los usuarios `operador.m3`, `conductor.m3` y `servicio.m4`.
   - **Redis 7.4.3**: gestiona el *rate limiting* distribuido de la API.
   - **API FastAPI (`api`)** y **Frontend Next.js (`frontend`)**.

### Flujos funcionales cubiertos

#### A. Flujo completo de habilitación (`backend/tests/e2e/test_flujo_habilitacion.py`)

* **`test_flujo_completo_de_habilitacion`**:
  1. Un operador autenticado da de alta un conductor con DNI único (`POST /api/v1/conductores`) y valida estado inicial `PENDIENTE` y respuesta `201`.
  2. Registra su licencia vigente (`POST /api/v1/conductores/{id}/documentacion`) y comprueba estado `VIGENTE`.
  3. Consulta el historial inicial de habilitación (`GET /api/v1/conductores/{id}/habilitacion`) verificando el evento de sistema `ALTA`.
  4. Registra un vehículo (`POST /api/v1/conductores/{id}/vehiculos`).
  5. Aprueba al conductor (`POST /api/v1/conductores/{id}/habilitacion` con `accion: APROBAR`) y verifica el registro de eventos (`ALTA` -> `APROBAR`) y el UUID del `id_operador` extraído del JWT de Keycloak.
  6. Aprueba el vehículo (`POST /api/v1/conductores/{id}/vehiculos/{id_vehiculo}/habilitacion`) y confirma su persistencia consultando el detalle (`GET .../vehiculos/{id_vehiculo}`).
  7. Verifica el historial consolidado final (`PENDIENTE` -> `APROBADA`).
* **`test_token_de_conductor_no_puede_aprobar`**: comprueba que un JWT con rol `conductor` recibe `403 SIN_PERMISOS` al intentar aprobar habilitaciones y no altera el historial.
* **`test_aprobacion_sin_licencia_vigente_no_cambia_estado_ni_historial`**: comprueba que aprobar sin licencia vigente responde `422 LICENCIA_VIGENTE_REQUERIDA` sin mutar el estado persistido.

#### B. Matriz de autorización por roles (`backend/tests/e2e/test_roles_servicio.py`)

* **`test_servicio_lee_los_endpoints_permitidos`**: verifica que la cuenta técnica `servicio.m4` (consumida por M4) puede leer listado, detalle, habilitación, vehículos, tipos de servicio, estado y ubicación (`200`).
* **`test_servicio_no_lista_solicitudes`** y **`test_servicio_recibe_403_en_toda_escritura`** (parametrizado en 8 endpoints de escritura): garantiza que `servicio.m4` recibe `403 SIN_PERMISOS`.
* **`test_conductor_no_puede_listar_conductores`**, **`test_conductor_solo_accede_a_su_propio_detalle`** y **`test_conductor_sobre_un_conductor_inexistente_recibe_403_y_no_404`**: validan aislamiento estricto por `id_conductor` del token (`403 ACCESO_PROHIBIDO` para recursos ajenos o inexistentes).

#### C. Verificación de humo e infraestructura (`.github/scripts/humo.sh`)

Después de `tests/e2e`, `humo.sh` valida:
- Consulta autenticada (`200`) y no autenticada (`401 NO_AUTENTICADO`).
- Activación del rate limit anónimo (`429 LIMITE_DE_SOLICITUDES` con cabecera `Retry-After`).
- Comportamiento *fail-closed* al detener Redis (`503 SERVICIO_TEMPORALMENTE_NO_DISPONIBLE` en `/api/v1/conductores` mientras `/salud` sigue respondiendo `200`).

### Ejecución local de las pruebas E2E

Desde la raíz del repositorio (con `.env` configurado a partir de `.env.example`):

```bash
# 1. Levantar y esperar el stack completo
CONSERVAR_ENTORNO=1 bash .github/scripts/humo.sh --preparar

# 2. Ejecutar suite E2E con reporte JUnit
cd backend
uv run pytest tests/e2e --strict-config --strict-markers -v -rs \
  --junitxml=reports/junit-e2e.xml

# 3. Ejecutar humo completo (detiene el stack al finalizar)
cd ..
bash .github/scripts/humo.sh
```
