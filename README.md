# M3 — Conductores y Vehículos

> **Módulo M3 — Conductores y Vehículos | Grupo 15**
>
>## Integrantes 
- Araujo Sabrina
- Balbuena Mario
- Barbagallo Lucas
- Dellamea Santiago
- Escobar Gonzalo
- Fernandez Oriana
- Fuentes Juan Pablo
- Sanchez Brisa
- Saravia Agustina
> 
> **Versión del Contrato OpenAPI:** `v3.0.1`
>
> **Fecha de actualización:** Diciembre 2026

Módulo **M3** de la plataforma distribuida de movilidad. Gestiona de forma integral el ciclo de vida de los conductores, sus vehículos (`AUTO` / `MOTO`), la verificación documental y habilitación administrativa, el estado operativo en tiempo real, la ubicación geográfica, la recepción de lotes de ofertas y el historial de calificaciones.

| ID | Módulo | Responsabilidad | Integraciones Clave |
| --- | --- | --- | --- |
| **M3** | **Conductores y Vehículos** | Perfil, habilitación con historial auditado, vehículos, documentación, estado operativo, ubicación, ofertas y calificaciones. | M1, M2, M4, M5, M6 |

### Entorno Productivo Desplegado en Azure (Container Apps)

| Servicio | URL Pública (HTTPS) |
| --- | --- |
| **Frontend (Web M3)** | https://ca-m3equipo15-prod-web.redpond-316e9ab8.chilecentral.azurecontainerapps.io |
| **Backend (API M3)** | https://ca-m3equipo15-prod-api.redpond-316e9ab8.chilecentral.azurecontainerapps.io |
| **Healthcheck API** | https://ca-m3equipo15-prod-api.redpond-316e9ab8.chilecentral.azurecontainerapps.io/salud |
| **Keycloak (Identidad · Realm `m3`)** | https://ca-m3equipo15-prod-keycloak.redpond-316e9ab8.chilecentral.azurecontainerapps.io |

> Infraestructura como código (**Terraform + Azure**) y despliegue continuo (**GitHub Actions con OIDC**): ver [`infra/terraform/README.md`](./infra/terraform/README.md).

---

## Índice

1. [Resumen Funcional y Alcance](#1-resumen-funcional-y-alcance)
2. [Documentación Técnica del Módulo (`docs/`)](#2-documentación-técnica-del-módulo-docs)
3. [Arquitectura, Stack Tecnológico y Estructura del Repositorio](#3-arquitectura-stack-tecnológico-y-estructura-del-repositorio)
4. [Contrato de la API (`OpenAPI v3.0.1`)](#4-contrato-de-la-api-openapi-v301)
5. [Reglas de Negocio y Concurrencia](#5-reglas-de-negocio-y-concurrencia)
6. [Catálogo de Errores](#6-catálogo-de-errores)
7. [Autenticación, Roles y Seguridad](#7-autenticación-roles-y-seguridad)
8. [Base de Datos y Migraciones](#8-base-de-datos-y-migraciones)
9. [Arranque Rápido con Docker Compose](#9-arranque-rápido-con-docker-compose)
10. [Testing, Cobertura y CI/CD](#10-testing-cobertura-y-cicd)
11. [Frontend (`Next.js BFF`)](#11-frontend-nextjs-bff)
12. [Integración con Otros Módulos (`M1`–`M6`)](#12-integración-con-otros-módulos-m1m6)

---

## 1. Resumen Funcional y Alcance

* **Gestión de conductores y vehículos:** Alta y consulta de conductores y vehículos (`AUTO` y `MOTO`), con asignación de tipos de servicio (`PASAJEROS`, `ENVIOS`).
* **Habilitación auditada:** Un operador puede `APROBAR`, `OBSERVAR`, `SUSPENDER` o `RECHAZAR` conductores y vehículos exigiendo motivo obligatorio y registrando cada transición en un historial inmutable de solo escritura.
* **Control documental:** Registro y cálculo automático de vigencia (`VIGENTE` / `VENCIDO`) para licencias de conducir y documentación vehicular (`SEGURO`, `CEDULA_VERDE`, `VTV`). La aprobación de un conductor exige licencia `VIGENTE`.
* **Operación en tiempo real:** Gestión de estado operativo (`DESCONECTADO`, `DISPONIBLE`, `EN_VIAJE` / `OCUPADO`), selección de vehículo activo, actualización de ubicación geográfica y recepción de lotes de ofertas y calificaciones.
* **API REST completa (`v3.0.1`):** 19 endpoints propios documentados en [`docs/contract/openapi.yaml`](./docs/contract/openapi.yaml), protegidos mediante autenticación JWT (`Keycloak 26.8.1`), control de acceso por roles (`operador`, `conductor`, `servicio`) y limitación de tasa distribuida.
* **Aislamiento de datos:** Base de datos PostgreSQL propia (`m3`) separada de la base de identidad (`keycloak`), gestionada exclusivamente por migraciones de Alembic.

---

## 2. Documentación Técnica del Módulo (`docs/`)

La documentación detallada de diseño, datos, seguridad, pruebas y decisiones técnicas se encuentra consolidada en la carpeta `docs/`:

| Documento | Contenido Principal |
| --- | --- |
| [`docs/arquitectura.md`](./docs/arquitectura.md) | Arquitectura Hexagonal (Puertos y Adaptadores), componentes Backend/Frontend, flujos críticos y topología de despliegue. |
| [`docs/dominio.md`](./docs/dominio.md) | Lenguaje ubicuo, agregados DDD, Value Objects inmutables, reglas de elegibilidad, máquinas de estado y excepciones. |
| [`docs/base-de-datos.md`](./docs/base-de-datos.md) | Modelo físico PostgreSQL, diccionario de tablas, restricciones `CHECK` / `UNIQUE`, concurrencia `FOR UPDATE` y Redis. |
| [`docs/seguridad.md`](./docs/seguridad.md) | Autenticación JWT (`RS256` / JWKS), matriz RBAC, prevención BOLA/IDOR, patrón BFF con cookies `httpOnly` y Rate Limiting. |
| [`docs/testing.md`](./docs/testing.md) | Pirámide de pruebas (unitarias, integración con Testcontainers, contrato OpenAPI, concurrencia, E2E y humo CI). |
| [`docs/adrs.md`](./docs/adrs.md) | Registro de Decisiones de Arquitectura (ADRs) y fundamentos técnicos del stack. |
| [`docs/contract/openapi.yaml`](./docs/contract/openapi.yaml) | Especificación OpenAPI 3.0.3 (versión `3.0.1`) del contrato REST de M3. |
| [`DESPLIEGUE.md`](./DESPLIEGUE.md) | Guía detallada de operación y despliegue local de punta a punta. |

---

## 3. Arquitectura, Stack Tecnológico y Estructura del Repositorio

M3 implementa **Arquitectura Hexagonal (Puertos y Adaptadores)** con regla de dependencia estricta hacia el interior (`api` $\rightarrow$ `aplicacion` $\rightarrow$ `dominio` $\leftarrow$ `infraestructura`), aislando las reglas de negocio respecto de FastAPI, SQLAlchemy y drivers externos.

### Stack Tecnológico

| Capa / Componente | Tecnologías |
| --- | --- |
| **Backend API** | Python 3.12, FastAPI, Uvicorn, Pydantic v2, `pydantic-settings`, `PyJWT` |
| **Gestor de Paquetes** | `uv` (lockfile reproducible) |
| **Persistencia y Caché** | PostgreSQL (bases aisladas `m3` y `keycloak`), SQLAlchemy 2.0, Alembic, `psycopg`, Redis |
| **Identidad y Acceso** | Keycloak 26.8.1 (Realm `m3`, JWKS con caché) |
| **Frontend (BFF + UI)** | Next.js 16.4 (App Router), React 19.3, TypeScript 5.9, Node 24 LTS |
| **Observabilidad** | OpenTelemetry (trazas, métricas y logs estructurados con `trace_id`) |
| **Testing y Calidad** | `pytest`, `pytest-cov`, `Testcontainers`, `openapi-core`, `httpx`, `Vitest`, `Testing Library`, `ruff` |
| **Infraestructura y CI/CD** | Docker, Docker Compose, Terraform, Azure Container Apps, GitHub Actions (OIDC) |

### Estructura de Carpetas

```text
.
├── backend/
│   ├── app/
│   │   ├── dominio/                     # Entidades, Value Objects, reglas de negocio y excepciones
│   │   ├── aplicacion/
│   │   │   ├── casos_de_uso/            # Casos de uso por operación del contrato
│   │   │   └── puertos/                 # Interfaces abstractas (repositorios, Unit of Work, reloj)
│   │   ├── infraestructura/
│   │   │   ├── repositorios/            # Implementaciones SQL con bloqueo pesimista
│   │   │   ├── db/                      # Modelos SQLAlchemy y gestión de sesiones
│   │   │   └── observabilidad.py        # Instrumentación OpenTelemetry
│   │   └── api/
│   │       ├── routers/                 # Endpoints FastAPI alineados a OpenAPI v3.0.1
│   │       ├── esquemas/                # DTOs HTTP de entrada y salida
│   │       ├── rate_limit.py            # Rate limiting distribuido (Redis + Lua + HMAC)
│   │       └── main.py                  # Aplicación FastAPI y manejadores de error
│   ├── tests/
│   │   ├── unitarios/                   # Dominio y casos de uso en memoria
│   │   ├── integracion/                 # Repositorios y concurrencia contra PostgreSQL real
│   │   ├── api/                         # Endpoints, JWT y RBAC
│   │   ├── contrato/                    # Validación contra docs/contract/openapi.yaml
│   │   ├── infra/                       # Migraciones, seed y realm Keycloak
│   │   └── e2e/                         # Flujos completos sobre Docker Compose
│   ├── Dockerfile
│   ├── pyproject.toml
│   ├── ruff.toml
│   └── .coveragerc
├── frontend/                            # Aplicación Next.js 16.4 + Proxy BFF (con Dockerfile)
├── infra/
│   ├── postgres/init/                   # Scripts de inicialización de bases y usuarios
│   ├── migraciones/                     # Configuración y versiones de Alembic
│   ├── seed/                            # Carga determinista e idempotente de datos de prueba
│   ├── keycloak/realm-m3.json           # Configuración declarativa del realm m3
│   └── terraform/                       # Infraestructura como código en Microsoft Azure
├── docs/
│   ├── contract/openapi.yaml            # Contrato OpenAPI v3.0.1
│   ├── diagramas/                       # Diagramas UML y fuentes PlantUML
│   └── *.md                             # Documentación técnica del módulo
├── docker-compose.yml                   # Orquestación local completa
├── compose.observability.yaml           # Stack opcional de observabilidad (OTel + Grafana)
├── .env.example                         # Plantilla de variables de entorno
└── .github/                             # Pipelines CI/CD y scripts de humo
```

---

## 4. Contrato de la API (`OpenAPI v3.0.1`)

* **Especificación:** [`docs/contract/openapi.yaml`](./docs/contract/openapi.yaml) (`OpenAPI 3.0.3`, versión de contrato **`3.0.1`**).
* **URL base local:** `http://localhost:8080/api/v1` (y sonda de salud en `http://localhost:8080/salud`).
* **Formato y Autenticación:** `application/json` con cabecera `Authorization: Bearer <JWT>` en todos los endpoints operativos.

### Endpoints Propios de M3 (19 operaciones)

| Método | Ruta | Descripción |
| --- | --- | --- |
| `POST` | `/conductores` | Registrar un nuevo conductor (`PENDIENTE`, `DESCONECTADO`). Responde `201` con `Location`. |
| `GET` | `/conductores` | Listar conductores con filtros combinables (`estado`, `habilitado`, `tipo_vehiculo`, `tipo_servicio`, `latitud`, `longitud`). Solo `operador` y `servicio`. |
| `GET` | `/conductores/{id_conductor}` | Obtener perfil completo del conductor con documentos, vehículos y estado de habilitación. |
| `GET` | `/conductores/{id_conductor}/habilitacion` | Consultar estado actual e historial cronológico de habilitación. |
| `POST` | `/conductores/{id_conductor}/habilitacion` | Ejecutar acción `APROBAR`, `OBSERVAR`, `SUSPENDER` o `RECHAZAR` con `motivo` obligatorio (solo `operador`). |
| `POST` | `/conductores/{id_conductor}/documentacion` | Registrar licencia de conducir (`tipo = LICENCIA`) calculando vigencia (`VIGENTE` / `VENCIDO`). |
| `POST` | `/conductores/{id_conductor}/vehiculos` | Registrar vehículo (`AUTO` o `MOTO`) con `patente`, `marca`, `modelo`, `anio` y `tipos_serv`. |
| `GET` | `/conductores/{id_conductor}/vehiculos` | Listar vehículos del conductor con filtros por `tipo` y `habilitacion`. |
| `GET` | `/conductores/{id_conductor}/vehiculos/{id_vehiculo}` | Obtener detalle de un vehículo específico del conductor. |
| `POST` | `/conductores/{id_conductor}/vehiculos/{id_vehiculo}/habilitacion` | Ejecutar acción de habilitación sobre el vehículo (solo `operador`). |
| `GET` | `/conductores/{id_conductor}/vehiculos/{id_vehiculo}/tipos-servicio` | Consultar tipos de servicio habilitados para el vehículo. |
| `POST` | `/conductores/{id_conductor}/vehiculos/{id_vehiculo}/documentacion` | Registrar documentación vehicular (`SEGURO`, `CEDULA_VERDE`, `VTV`). |
| `GET` | `/conductores/{id_conductor}/estado` | Consultar estado operativo (`DESCONECTADO`, `CONECTADO`, `DISPONIBLE`, `OCUPADO`) y `id_vehiculo_activo`. |
| `PATCH` | `/conductores/{id_conductor}/estado` | Actualizar estado operativo, vehículo activo y coordenadas de ubicación. |
| `GET` | `/conductores/{id_conductor}/ubicacion` | Obtener última ubicación registrada y marca temporal (`null` si aún no reportó). |
| `GET` | `/conductores/{id_conductor}/solicitudes` | Listar solicitudes/ofertas recibidas por el conductor. |
| `POST` | `/solicitudes/ofertas/lotes` | Recibir lote de ofertas de una solicitud emitido por **M5** (`servicio`). |
| `POST` | `/conductores/{id_conductor}/calificaciones` | Registrar calificación de un cliente hacia el conductor emitida por **M2** (`servicio`). |
| `POST` | `/conductores/{id_conductor}/calificaciones-cliente` | Registrar calificación del conductor hacia el cliente. |

---

## 5. Reglas de Negocio y Concurrencia

### Conductores y Vehículos

* **Alta de conductor:** Se crea con habilitación `PENDIENTE` y estado operativo `DESCONECTADO`. El DNI debe cumplir `^[0-9]{7,8}$` y ser único en el sistema; `nombre`, `apellido`, `telefono` y `email` válido son obligatorios.
* **Alta de vehículo:** Soporta `AUTO` o `MOTO` con `patente` única normalizada y al menos un tipo de servicio (`PASAJEROS` o `ENVIOS`) sin duplicados. Inicia en estado `PENDIENTE`.
* **Documentación:** Un documento es `VIGENTE` si `fecha_vencimiento >= hoy` y `VENCIDO` en caso contrario. Se exige `fecha_vencimiento > fecha_emision` y `url_archivo` con esquema `http` o `https` normalizado.

### Máquina de Estados de Habilitación

* Cada alta genera un evento inicial `ALTA`. Toda acción posterior exige un `motivo` no vacío, toma el `id_operador` del token JWT y persiste un evento inmutable en el historial.
* **Regla crítica de aprobación:** Para pasar un conductor a `APROBADA` es obligatorio que posea una licencia en estado `VIGENTE`; de lo contrario se rechaza con `422 LICENCIA_VIGENTE_REQUERIDA`.

| Estado Actual | Transiciones Permitidas |
| --- | --- |
| `PENDIENTE` | `APROBADA`, `OBSERVADA`, `RECHAZADA` |
| `OBSERVADA` | `APROBADA`, `RECHAZADA` |
| `APROBADA` | `SUSPENDIDA` |
| `SUSPENDIDA` | `APROBADA`, `RECHAZADA` |
| `RECHAZADA` | *(Estado terminal)* |

### Control de Concurrencia

* Las operaciones críticas de habilitación y cambio de estado adquieren bloqueo pesimista a nivel de fila (`SELECT ... FOR UPDATE`) dentro de la misma unidad de trabajo transaccional.
* Ante colisiones simultáneas sobre DNI, patente, transición de estado o respuesta de solicitud, el sistema garantiza consistencia ACID y responde `409 Conflict`.

---

## 6. Catálogo de Errores

Todas las respuestas de error mantienen un formato JSON uniforme:

```json
{
  "codigo": "string",
  "mensaje": "string"
}
```

| HTTP | Código | Descripción |
| --- | --- | --- |
| `400` | `SOLICITUD_INVALIDA` | Payload o parámetros fuera de esquema (DNI inválido, motivo vacío, parámetro obsoleto `disponible`, coordenadas incompletas). |
| `401` | `NO_AUTENTICADO` | Token JWT ausente, malformado, expirado o con firma/emisor inválido. |
| `403` | `SIN_PERMISOS` | El rol del token no está autorizado para ejecutar la operación. |
| `403` | `ACCESO_PROHIBIDO` | Intento de acceder o operar sobre recursos de otro `id_conductor` (prevención BOLA/IDOR). |
| `404` | `NO_ENCONTRADO` | El conductor, vehículo o recurso solicitado no existe. |
| `409` | `DNI_DUPLICADO` | Ya existe un conductor registrado con ese DNI. |
| `409` | `PATENTE_DUPLICADA` | Ya existe un vehículo registrado con esa patente. |
| `409` | `TRANSICION_INVALIDA` | Transición de estado de habilitación no permitida por la máquina de estados. |
| `409` | `SOLICITUD_YA_RESPONDIDA` | La solicitud ya fue procesada previamente. |
| `410` | `SOLICITUD_VENCIDA` | La oferta superó su tiempo de expiración. |
| `422` | `LICENCIA_VIGENTE_REQUERIDA` | Intento de aprobar un conductor sin licencia vigente. |
| `422` | `DATOS_INVALIDOS` | Violación de regla de negocio (ej. fecha de vencimiento anterior a emisión). |
| `422` | `CONDUCTOR_NO_HABILITADO` | El conductor no cumple requisitos para pasar a disponible o aceptar solicitudes. |
| `429` | `LIMITE_EXCEDIDO` | Se superó la cuota de peticiones en la ventana deslizante (`Retry-After`). |
| `500` | `ERROR_INTERNO` | Error inesperado controlado sin exposición de detalles internos. |
| `503` | `SERVICIO_NO_DISPONIBLE` | Dependencia crítica de control temporalmente inaccesible (*fail-closed*). |

---

## 7. Autenticación, Roles y Seguridad

* **Validación JWT:** Tokens emitidos por **Keycloak 26.8.1** (Realm `m3`) verificados localmente en FastAPI mediante `PyJWT` y claves públicas `JWKS` cacheadas.
* **Roles del sistema:**
  * **`operador`**: Gestión administrativa completa; único rol habilitado para aprobar, observar, suspender o rechazar conductores y vehículos. Utiliza el claim UUID `id_operador` para auditoría.
  * **`conductor`**: Autogestión limitada exclusivamente a sus propios recursos, validando que `{id_conductor}` coincida con el claim UUID `id_conductor` del token.
  * **`servicio`**: Cuenta técnica utilizada por los módulos internos (`M2`, `M4`, `M5`) para consultar estado/ubicación, enviar lotes de ofertas y registrar calificaciones.
* **Defensa en profundidad:** Proxy BFF en Next.js con sesiones aisladas en cookies `httpOnly`, sanitización de logs y rate limiting distribuido con ventana deslizante en Redis (`Lua` + anonimización `HMAC-SHA256` + política *fail-closed*).

---

## 8. Base de Datos y Migraciones

M3 opera sobre su propia base de datos PostgreSQL (`m3`), completamente aislada de la base `keycloak` mediante usuarios y permisos independientes:

| Tabla | Descripción |
| --- | --- |
| `conductor` | Perfil del conductor, `dni` único, estado de habilitación (`PENDIENTE`), estado operativo (`DESCONECTADO`) y acumuladores de calificación. |
| `vehiculo` | Datos técnicos del vehículo (`AUTO` / `MOTO`) y `patente` única. |
| `vehiculo_tipo_servicio` | Relación de tipos de servicio (`PASAJEROS`, `ENVIOS`) habilitados por vehículo. |
| `documento_conductor` | Licencia de conducir con fechas de emisión/vencimiento y URL normalizada. |
| `vehiculo_documento` | Documentación vehicular (`SEGURO`, `CEDULA_VERDE`, `VTV`). |
| `solicitud` | Ofertas y solicitudes asignadas al conductor con control de expiración y respuesta. |
| `habilitacion_evento_conductor` | Auditoría histórica de solo escritura sobre cambios de habilitación del conductor. |
| `habilitacion_evento_vehiculo` | Auditoría histórica de solo escritura sobre cambios de habilitación del vehículo. |

### Gestión de Esquema y Datos Iniciales

```bash
# Aplicar migraciones hasta la última versión
alembic -c infra/migraciones/alembic.ini upgrade head

# Revertir esquema
alembic -c infra/migraciones/alembic.ini downgrade base

# Cargar datos de prueba deterministas e idempotentes
python infra/seed/cargar_datos.py
```

---

## 9. Arranque Rápido con Docker Compose

El archivo `docker-compose.yml` en la raíz levanta el entorno completo (PostgreSQL, Keycloak, migraciones, seed, API y Frontend) respetando el orden de dependencias mediante *healthchecks*:

1. **Configurar variables de entorno** (no commitear `.env`):

   ```bash
   cp .env.example .env
   ```

   Completar las claves vacías en `.env` (recomendado: `openssl rand -hex 32`).

2. **Construir y levantar todos los servicios:**

   ```bash
   docker compose up --build
   ```

3. **Endpoints locales disponibles:**

   | Servicio | URL / Puerto |
   | --- | --- |
   | **Frontend Web** | http://localhost:3000 |
   | **Backend API** | http://localhost:8080/api/v1 |
   | **Healthcheck API** | http://localhost:8080/salud |
   | **Keycloak (Realm `m3`)** | http://localhost:8081 |
   | **PostgreSQL** | `localhost:5432` |

4. **Obtener token de prueba (`operador.m3`):**

   ```bash
   set -a && . ./.env && set +a
   curl -s -X POST http://localhost:8081/realms/m3/protocol/openid-connect/token \
     -d grant_type=password \
     -d client_id=m3-api \
     -d client_secret="$KEYCLOAK_M3_CLIENT_SECRET" \
     -d username=operador.m3 \
     -d password="$M3_OPERADOR_PASSWORD"
   ```

5. **Detener el entorno:**

   ```bash
   docker compose down        # conserva volúmenes
   docker compose down -v     # elimina volúmenes y reinicia bases
   ```

---

## 10. Testing, Cobertura y CI/CD

La suite automatizada abarca todos los niveles de la pirámide de calidad:

| Nivel | Ubicación | Alcance |
| --- | --- | --- |
| **Unitarios** | `backend/tests/unitarios/` | Reglas de dominio, máquinas de estado y casos de uso con repositorios en memoria. |
| **API y Seguridad** | `backend/tests/api/` | Endpoints FastAPI, validación JWT, RBAC y catálogo de errores. |
| **Integración y Concurrencia** | `backend/tests/integracion/` | Repositorios SQL sobre PostgreSQL real (`Testcontainers`) y bloqueo pesimista `FOR UPDATE`. |
| **Contrato OpenAPI** | `backend/tests/contrato/` | Validación estricta de esquemas, ejemplos y respuestas reales frente a `openapi.yaml` (`v3.0.1`). |
| **Infraestructura** | `backend/tests/infra/` | Esquema, migraciones Alembic, seed idempotente y configuración del realm Keycloak. |
| **E2E y Humo** | `backend/tests/e2e/` y `.github/scripts/humo.sh` | Flujos completos autenticados contra el stack real en Docker Compose. |
| **Frontend** | `frontend/` (`Vitest`) | Componentes, pantallas, proxy BFF y manejo de sesión. |

### Ejecución de Pruebas

```bash
cd backend
uv sync --frozen --all-groups
uv run pytest tests/unitarios --cov=app
uv run pytest --ignore=tests/e2e --cov=app --cov-fail-under=65
```

> **Métricas de referencia CI:** 1.392 tests de backend ejecutados con **98,13 % de cobertura**, 16 pruebas E2E y 181 tests de frontend, integrados en GitHub Actions con despliegue automatizado a **Azure Container Apps** vía OIDC.

---

## 11. Frontend (`Next.js BFF`)

* **Funcionalidades:** Panel administrativo con listado y gestión de habilitación de conductores; portal del conductor con inicio de sesión, control de estado operativo, consulta de solicitudes y vista de viaje en curso.
* **Arquitectura BFF:** Las peticiones al backend y la obtención de tokens contra Keycloak se ejecutan desde el servidor de Next.js utilizando cookies `httpOnly`, evitando exponer secretos o tokens en el navegador.
* **Ejecución en modo desarrollo independiente:**

  ```bash
  cd frontend
  npm ci
  cp .env.example .env.local
  npm run dev     # http://localhost:3000
  npm run test    # Suite Vitest + Testing Library
  npm run build   # Compilación de producción
  ```

---

## 12. Integración con Otros Módulos (`M1`–`M6`)

| Módulo | Dirección | Mecanismo e Intercambio |
| --- | --- | --- |
| **M1 — Identidad y Acceso** | M1 $\rightarrow$ M3 | Emisión de tokens JWT (`Keycloak`, Realm `m3`) validados por M3 mediante firma y claims de rol/identidad. |
| **M2 — Clientes** | M2 $\rightarrow$ M3 | `POST /conductores/{id_conductor}/calificaciones` (rol `servicio`) para registrar la puntuación recibida tras un viaje. |
| **M4 — Ubicación y Disponibilidad** | M4 $\rightarrow$ M3 | Consulta de disponibilidad (`GET /conductores/{id_conductor}/estado`) y posición (`GET /conductores/{id_conductor}/ubicacion`) con rol `servicio`. |
| **M5 — Solicitud y Despacho** | M5 $\leftrightarrow$ M3 | M5 envía lotes de ofertas mediante `POST /solicitudes/ofertas/lotes` (`servicio`); M3 expone `GET /conductores/{id_conductor}/solicitudes` y recibe actualizaciones de estado (`OCUPADO`) vía `PATCH`. |
| **M6 — Viajes y Ciclo de Vida** | App $\rightarrow$ M6 $\rightarrow$ M3 | Los hitos operativos del viaje se notifican a M6 y se reflejan en el estado operativo del conductor en M3 (`PATCH /conductores/{id_conductor}/estado`). |
