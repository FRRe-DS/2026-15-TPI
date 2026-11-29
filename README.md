# M3 - Conductores y Vehículos
**Grupo 15.**

Módulo **M3** de la plataforma distribuida de movilidad. 

| **ID** | **Módulo** | **Responsabilidad** | **Integraciones clave** |
|---|---|---|---|
| **M3** | **Conductores y Vehículos** | Perfil, habilitación, vehículos, documentación y estado operativo. | M1, M4, M5, M6. |

> Este README es la documentación del módulo y se va completando a medida que avanza el trabajo. Todo lo que figura acá sale del contrato [`openapi.yaml`](./docs/contract/openapi.yaml) y del documento de planificación de la Iteración 1. Lo que todavía no está definido está marcado como **Pendiente**.

---
 
## De qué trata este módulo
 
**M3 es el servicio de la plataforma de movilidad que gestiona a los conductores y sus vehículos.**
 
- Registra conductores y vehículos (autos y motos) y guarda la licencia del conductor.
- Un operador puede aprobar, observar, suspender o rechazar a un conductor o a un vehículo, siempre con un motivo y con historial.
- Un conductor solo se aprueba si tiene la licencia vigente.
- Expone una API REST de 19 endpoints ([ver contrato](#contrato-de-la-api)): 10 se construyeron en la Iteración 1 ([ver alcance](#alcance-de-la-iteración-1)) y los 9 restantes en la Iteración 2. Con la Iteración 2 el backend implementa los 19.
- Cada pedido se autentica con un token JWT emitido por Keycloak, con roles de operador, de conductor y de servicio (cuenta técnica de lectura para M4) ([ver autenticación](#autenticación-y-roles)).
- Tiene su propia base de datos PostgreSQL y no consulta datos de otros módulos ([ver base de datos](#base-de-datos)).
- Una pantalla web muestra el listado de conductores ([ver frontend](#frontend)).
- Todo se levanta con Docker Compose ([ver arranque rápido](#arranque-rápido)), y cada cambio pasa por un CI antes de integrarse.
- Se integra con los módulos M1, M4, M5 y M6 ([ver integración](#integración-con-otros-módulos)).


---

## Índice

1. [Alcance de la Iteración 1](#alcance-de-la-iteración-1)
2. [Arquitectura y estructura del repositorio](#arquitectura-y-estructura-del-repositorio)
3. [Contrato de la API](#contrato-de-la-api)
4. [Reglas de negocio](#reglas-de-negocio)
5. [Errores](#errores)
6. [Autenticación y roles](#autenticación-y-roles)
7. [Base de datos](#base-de-datos)
8. [Entorno con Docker Compose](#entorno-con-docker-compose)
9. [Testing y CI](#testing-y-ci)
10. [Frontend](#frontend)
11. [Integración con otros módulos](#integración-con-otros-módulos)
12. [Cómo trabajamos](#cómo-trabajamos)
13. [Estado de la Iteración 1](#estado-de-la-iteración-1)
14. [Pendientes](#pendientes) 
15. [Planificación de la Iteración 2 — Plataforma y Seguridad](./specs/iteracion2-seguridad/plan.md)

---

## Alcance de la Iteración 1

La API de M3 tiene **19 endpoints propios**. La Iteración 1 cubrió **10** y la Iteración 2 sumó los otros **9** (tipos de servicio y documentación del vehículo, estado, ubicación, ofertas de M5 y calificaciones); la tabla de endpoints los marca con su iteración.

Los 10 endpoints de la Iteración 1:

- `POST /conductores`, `GET /conductores` y `GET /conductores/{id_conductor}`
- `GET` y `POST /conductores/{id_conductor}/habilitacion`
- `POST /conductores/{id_conductor}/documentacion` (la licencia)
- `POST` y `GET /conductores/{id_conductor}/vehiculos`, y `GET /conductores/{id_conductor}/vehiculos/{id_vehiculo}`
- `POST /conductores/{id_conductor}/vehiculos/{id_vehiculo}/habilitacion`

---

## Arquitectura y estructura del repositorio

M3 tiene una **API en FastAPI**, su **propia base PostgreSQL**, **Keycloak** para los tokens y un **frontend en Next.js**. La API, PostgreSQL y Keycloak se levantan con Docker Compose; el frontend se ejecuta con npm.

El backend se divide en dos mitades que se comunican por interfaces (puertos) definidas en `specs/iteracion1/contracts/casos-de-uso.md`:

- **Lógica:** reglas del negocio, casos de uso y repositorios.
- **Servidor:** la API FastAPI. Llama a los casos de uso, valida el token y devuelve los errores en el formato del contrato.

### Tecnologías

| Parte | Tecnología |
|---|---|
| API | Python 3.12, FastAPI, Uvicorn, pydantic-settings, PyJWT |
| Gestor de dependencias | uv |
| Base de datos | PostgreSQL, SQLAlchemy, Alembic, psycopg |
| Identidad | Keycloak 26.8.1 |
| Frontend | Next.js 16.4, React 19.3, TypeScript 5.9, Node 24 LTS |
| Tests | pytest, pytest-cov, Testcontainers, openapi-core, httpx, Vitest con Testing Library |
| Calidad de código | ruff |
| Contenedores | Docker y Docker Compose |
| CI | GitHub Actions |

> La justificación de la elección del stack (RNF-01) va en `docs/justificacion-stack.md`.

### Estructura de carpetas

```
.
├── backend/
│   ├── app/
│   │   ├── dominio/                     # Entidades y reglas del negocio
│   │   ├── aplicacion/
│   │   │   ├── casos_de_uso/            # Un caso de uso por operación
│   │   │   └── puertos/                 # Interfaces (repositorios, unidad de trabajo, reloj)
│   │   ├── infraestructura/
│   │   │   ├── repositorios/            # Repositorios SQL
│   │   │   └── db/                      # Modelos SQLAlchemy y sesión
│   │   └── api/
│   │       ├── routers/                 # Endpoints FastAPI
│   │       └── esquemas/                # Esquemas de entrada y salida
│   ├── tests/
│   │   ├── unitarios/
│   │   ├── integracion/                 # Repositorios y concurrencia (Testcontainers)
│   │   ├── api/
│   │   ├── contrato/
│   │   └── infra/
│   ├── Dockerfile
│   ├── pyproject.toml
│   ├── ruff.toml
│   └── .coveragerc
├── docker-compose.yml                   # Stack completo (único Compose del repo)
├── .env.example                         # Variables del stack, sin valores reales
├── infra/
│   ├── postgres/init/                   # Creación de las bases
│   ├── migraciones/                     # Alembic
│   ├── seed/                            # Datos de prueba
│   └── keycloak/realm-m3.json
├── frontend/                            # Next.js (con Dockerfile)
├── docs/
│   └── contract/openapi.yaml            # Contrato de la API
└── .github/                             # Workflows de CI y scripts
```

---

## Contrato de la API

- Especificación: [`docs/contract/openapi.yaml`](./docs/contract/openapi.yaml) (OpenAPI 3.0.3), versión 3.0.0.
- **El contrato dirige:** no se implementa ningún endpoint que no esté en el `openapi.yaml`.
- URL base en desarrollo local: `http://localhost:8080/api/v1`
- Formato: JSON.
- Seguridad: Bearer JWT (`bearerAuth`) en todos los endpoints.

### Endpoints propios de M3

| Método | Ruta | Descripción | Iter. |
|---|---|---|---|
| `POST` | `/conductores` | Crear conductor. Queda `PENDIENTE` y en estado `DESCONECTADO`. | 1 |
| `GET` | `/conductores` | Listar conductores. Filtros: `estado`, `habilitado`, `tipo_vehiculo`, `tipo_servicio`, `latitud`, `longitud`. | 1 |
| `GET` | `/conductores/{id_conductor}` | Obtener conductor con documentos, vehículos y habilitación. | 1 |
| `GET` | `/conductores/{id_conductor}/habilitacion` | Estado e historial de habilitación. | 1 |
| `POST` | `/conductores/{id_conductor}/habilitacion` | Aprobar, observar, suspender o rechazar conductor. Solo operadores. | 1 |
| `POST` | `/conductores/{id_conductor}/documentacion` | Registrar la licencia del conductor. | 1 |
| `POST` | `/conductores/{id_conductor}/vehiculos` | Registrar vehículo. | 1 |
| `GET` | `/conductores/{id_conductor}/vehiculos` | Listar vehículos del conductor. Filtros: `tipo`, `habilitacion`. | 1 |
| `GET` | `/conductores/{id_conductor}/vehiculos/{id_vehiculo}` | Obtener vehículo. | 1 |
| `POST` | `/conductores/{id_conductor}/vehiculos/{id_vehiculo}/habilitacion` | Aprobar, observar, suspender o rechazar vehículo. Solo operadores. | 1 |
| `GET` | `/conductores/{id_conductor}/vehiculos/{id_vehiculo}/tipos-servicio` | Tipos de servicio del vehículo y su habilitación. | 2 |
| `POST` | `/conductores/{id_conductor}/vehiculos/{id_vehiculo}/documentacion` | Registrar documentación del vehículo (`SEGURO`, `CEDULA_VERDE`, `VTV`). | 2 |
| `GET` | `/conductores/{id_conductor}/estado` | Consultar el estado (`DESCONECTADO`, `CONECTADO`, `DISPONIBLE` u `OCUPADO`) y el vehículo activo (la ubicación va en `/ubicacion`). Lo consulta M4. | 2 |
| `PATCH` | `/conductores/{id_conductor}/estado` | Actualizar estado, vehículo activo y ubicación. `OCUPADO` se pide desde `DISPONIBLE` después de aceptar una oferta en M5. | 2 |
| `GET` | `/conductores/{id_conductor}/ubicacion` | Consultar la última ubicación registrada y su fecha (`null` si no hay). Lo consulta M4. | 2 |
| `GET` | `/conductores/{id_conductor}/solicitudes` | Listar las ofertas que M5 envió al conductor. | 2 |
| `POST` | `/solicitudes` | M5 envía un lote de ofertas; M3 las guarda como `PENDIENTE`. | 3 |
| `POST` | `/conductores/{id_conductor}/calificaciones` | M2 registra la calificación del conductor por un viaje. | 3 |
| `POST` | `/conductores/{id_conductor}/calificaciones-cliente` | El conductor califica al cliente al terminar un viaje. | 3 |

El contrato 3.0.0 reemplaza `conectado` y `disponible` por un único campo `estado`. La API devuelve `estado`, `puntaje_promedio`, `cantidad_calificaciones` y, en la lectura, `id_vehiculo_activo`. Todos los IDs son UUID: los claims `id_conductor` e `id_operador` del token también.

### Detalle de los endpoints

**Conductores**

- `POST /conductores` responde `201` con el encabezado `Location` y el conductor creado. Campos: `dni`, `nombre`, `apellido`, `telefono`, `email`.
- `GET /conductores` filtra por `habilitado` (`true` solo con habilitación `APROBADA`), `estado`, `tipo_vehiculo` y `tipo_servicio` (al menos un vehículo con ese servicio habilitado), todos combinables. Solo lo usan los roles operador y servicio; un conductor recibe `403`. El parámetro `disponible` de la versión 1.0.0 ya no existe: responde `400 SOLICITUD_INVALIDA` y avisa que se reemplazó por `estado`, para que un cliente sin migrar no reciba a todos los conductores como si estuvieran disponibles.
- `GET /conductores/{id_conductor}` devuelve el conductor con sus documentos (con el estado calculado) y sus vehículos resumidos.

> ℹ️ Los parámetros `latitud` y `longitud` de `GET /conductores` se aceptan (juntos y en rango; si viene uno solo, `400`) pero no filtran ni ordenan: la búsqueda por cercanía la hace M4 con las coordenadas que M3 devuelve.

**Habilitación**

- `GET .../habilitacion` devuelve el estado actual y el historial en orden cronológico.
- `POST .../habilitacion` recibe `accion` (`APROBAR`, `OBSERVAR`, `SUSPENDER`, `RECHAZAR`) y `motivo` (obligatorio). Responde con el estado y los eventos. El `id_operador` se toma del token.
- Solo puede usarlo un usuario con rol **operador**.

**Licencia del conductor**

- `POST .../documentacion` registra la licencia (`tipo` = `LICENCIA`) con `numero`, `categoria` (opcional), `fecha_emision`, `fecha_vencimiento` y `url_archivo`.
- Responde `201` con el estado calculado: `VIGENTE` o `VENCIDO`.

**Vehículos**

- `POST .../vehiculos` registra un vehículo (`AUTO` o `MOTO`) con `patente`, `marca`, `modelo`, `anio` y `tipos_serv` (al menos uno, sin repetidos).
- `GET .../vehiculos` lista los vehículos del conductor. Filtros: `tipo` y `habilitacion`.
- `GET .../vehiculos/{id_vehiculo}` devuelve el vehículo. Si es de otro conductor, responde `404`.
- `POST .../vehiculos/{id_vehiculo}/habilitacion` funciona igual que la del conductor, pero sobre el vehículo.

---

## Reglas de negocio

**Conductores**

- Un conductor nuevo queda con habilitación `PENDIENTE`, estado `DESCONECTADO`.
- El DNI debe tener 7 u 8 dígitos (`^[0-9]{7,8}$`). `nombre`, `apellido` y `telefono` son obligatorios, y el email debe tener formato válido.
- No puede haber dos conductores con el mismo DNI.

**Habilitación (conductor y vehículo)**

- Cada acción exige un `motivo` no vacío y queda registrada como un evento con estado anterior, estado nuevo, motivo, `id_operador` y fecha. El historial es de solo escritura (no se modifica ni se borra).
- Al crear un conductor o un vehículo se genera un evento `ALTA` generado por el sistema (sin estado anterior ni operador).
- Transiciones válidas del conductor:

| Estado actual | Puede pasar a |
|---|---|
| `PENDIENTE` | `APROBADA`, `OBSERVADA`, `RECHAZADA` |
| `OBSERVADA` | `APROBADA`, `RECHAZADA` |
| `APROBADA` | `SUSPENDIDA` |
| `SUSPENDIDA` | `APROBADA`, `RECHAZADA` |
| `RECHAZADA` | _(estado final)_ |

- Cualquier otra transición se rechaza con `TRANSICION_INVALIDA`.
- **Para aprobar a un conductor tiene que tener una licencia `VIGENTE`.** Sin licencia, o con licencia `VENCIDO`, se rechaza con `LICENCIA_VIGENTE_REQUERIDA` y el estado no cambia.
- La aprobación de un vehículo no tiene la regla de la licencia. Además, un vehículo de otro conductor se trata como inexistente.
- Para registrar una habilitación, la unidad de trabajo bloquea la fila (`SELECT ... FOR UPDATE`) y el estado y el evento se guardan en la misma transacción.

**Documentación**

- El estado es `VIGENTE` si `fecha_vencimiento` es igual o posterior a hoy, y `VENCIDO` si es anterior.
- `fecha_vencimiento` debe ser posterior a `fecha_emision`, y `url_archivo` debe ser una URL `http` o `https` (se guarda y se devuelve normalizada: `https://host` pasa a `https://host/`).

**Vehículos**

- El tipo es `AUTO` o `MOTO`. Tiene que tener al menos un tipo de servicio (`PASAJEROS` o `ENVIOS`), sin repetidos.
- Un vehículo nuevo queda `PENDIENTE` y todos sus tipos de servicio quedan sin habilitar.
- No puede haber dos vehículos con la misma patente.

**Concurrencia**

- Si dos pedidos llegan a la vez con el mismo DNI o la misma patente, gana uno y el otro recibe `409`.
- Si dos acciones de habilitación llegan a la vez sobre el mismo conductor, una se aplica y la otra recibe `409`.

---

## Errores

Todos los errores usan el mismo formato:

```json
{
  "codigo": "string",
  "mensaje": "string"
}
```

| HTTP | Código | Cuándo |
|---|---|---|
| `400` | `SOLICITUD_INVALIDA` | La forma del pedido no cumple el contrato (DNI inválido, motivo vacío, sin tipos de servicio, etc.). |
| `401` | `NO_AUTENTICADO` | Token ausente, malformado, con firma inválida, vencido o de otro emisor. |
| `403` | `SIN_PERMISOS` | El rol no permite la operación. |
| `403` | `ACCESO_PROHIBIDO` | El conductor intenta acceder a recursos de otro conductor o el token no trae un `id_conductor` con formato UUID. |
| `404` | `NO_ENCONTRADO` | El recurso no existe. |
| `409` | `DNI_DUPLICADO` | Ya existe un conductor con ese DNI. |
| `409` | `PATENTE_DUPLICADA` | Ya existe un vehículo con esa patente. |
| `409` | `TRANSICION_INVALIDA` | La transición de habilitación no está permitida. |
| `409` | `SOLICITUD_DUPLICADA` | Ya existe una oferta con el mismo `oferta_id` y datos distintos. |
| `409` | `CALIFICACION_DUPLICADA` | El viaje ya fue calificado con otro puntaje o comentario. |
| `422` | `LICENCIA_VIGENTE_REQUERIDA` | Se intenta aprobar un conductor sin licencia vigente. |
| `422` | `DATOS_INVALIDOS` | Se incumple una regla de negocio (por ejemplo, vencimiento anterior a la emisión). |
| `422` | `CONDUCTOR_NO_HABILITADO` | El conductor no cumple las condiciones para quedar disponible. |
| `429` | `LIMITE_DE_SOLICITUDES` | Se alcanzó el límite de pedidos; reintente después de `Retry-After`. |
| `500` | `ERROR_INTERNO` | Error inesperado. No expone detalles internos. |
| `503` | `SERVICIO_TEMPORALMENTE_NO_DISPONIBLE` | El servicio no está disponible temporalmente. |

El catálogo completo está en `specs/iteracion1/contracts/errores.md`.

---

## Autenticación y roles

- Todos los endpoints requieren `Authorization: Bearer <JWT>`.
- Los tokens los emite **Keycloak** y la API los valida localmente con PyJWT y el JWKS (con caché).
- Roles: **`operador`**, **`conductor`** y **`servicio`** (cuenta técnica de M4, solo lectura).
- Las acciones de habilitación solo pueden hacerlas usuarios con rol `operador`.
- El rol `servicio` solo puede leer conductores, vehículos, estado y ubicación; cualquier escritura responde `403 SIN_PERMISOS`.
- Un conductor solo accede a lo suyo en todos los endpoints con `{id_conductor}`, incluidas sus ofertas y calificaciones. El `id_conductor` sale del claim UUID del token, no de lo que envíe el cliente; si pide datos de otro conductor, responde `403 ACCESO_PROHIBIDO`. El operador y el servicio no tienen esa restricción.
- `GET /conductores` es solo de operador y servicio. El alta de conductor la hacen el operador o el conductor.
- El usuario operador tiene un atributo UUID `id_operador`, que Keycloak incluye en el token como un claim UUID. La API lo usa para registrar quién hizo cada acción.

**Realm de Keycloak** (`infra/keycloak/realm-m3.json`):

- Realm: `m3`.
- Roles `operador`, `conductor` y `servicio`, con usuarios de prueba.
- Cliente confidencial con concesión de contraseña habilitada.
- No contiene secretos ni contraseñas literales: se sustituyen por variables de entorno (`${VARIABLE}`).

> ⚠️ **Pendiente:** definir cómo se relaciona este Keycloak con el módulo **M1 (Identidad y Acceso)**.

---

## Base de datos

M3 tiene su **propia base de datos** y nunca consulta tablas de otro módulo (RNF-05).

- Hay dos bases separadas en la misma instancia de PostgreSQL: `m3` y `keycloak`, con usuarios distintos. El usuario de `m3` no puede conectarse a la base de `keycloak`.
- El esquema cambia **solo con migraciones de Alembic**.

**Tablas**

| Tabla | Contenido |
|---|---|
| `conductor` | Datos del conductor. `dni` único. Habilitación inicial `PENDIENTE`; `estado` `DESCONECTADO`; `suma_puntajes` y `cantidad_calificaciones` en 0. |
| `vehiculo` | Datos del vehículo. `patente` única. |
| `vehiculo_tipo_servicio` | Tipos de servicio de cada vehículo y si están habilitados. |
| `documento_conductor` | Licencia del conductor. |
| `vehiculo_documento` | Documentación del vehículo (`SEGURO`, `CEDULA_VERDE`, `VTV`). |
| `solicitud` | Ofertas de viaje que M5 envió a cada conductor: `oferta_id` (PK), `solicitud_id`, tipo de vehículo, origen, destino, estado y vencimiento. |
| `calificacion` | Puntaje (1 a 5) que un cliente dio al conductor en un viaje. |
| `calificacion_cliente` | Puntaje y comentario opcional (hasta 500 caracteres) que el conductor dio al cliente. |
| `habilitacion_evento_conductor` | Historial de habilitación del conductor. |
| `habilitacion_evento_vehiculo` | Historial de habilitación del vehículo. |

Todas las claves primarias y foráneas son UUID con `gen_random_uuid()` por defecto; los IDs históricos se convirtieron con `uuid5` y el seed usa el mismo helper. Hay restricciones `CHECK` en los estados de habilitación, el tipo de vehículo (`AUTO`/`MOTO`), los tipos de servicio (`PASAJEROS`/`ENVIOS`) y la acción. También hay claves foráneas.

**Comandos**

```bash
alembic upgrade head     # crea el esquema
alembic downgrade base   # lo elimina
```

Las migraciones están en `infra/migraciones/` (`alembic.ini`, `env.py`, `versions/0001_esquema_inicial.py`, `versions/0002_iteracion2.py` y `versions/0003_uuid_contrato_3.py`).

**Datos de prueba (seed)**

`infra/seed/cargar_datos.py` carga datos de forma determinista e idempotente (correrlo dos veces no duplica nada). Incluye:

- Conductores en distintos estados de habilitación.
- Al menos uno con licencia `VIGENTE` y otro con licencia `VENCIDO`.
- Al menos uno en estado `DISPONIBLE`.
- Al menos un vehículo.
- Ofertas `PENDIENTE` vigentes y vencidas, y calificaciones de ambos sentidos.
- Un evento `ALTA` por cada entidad.

---

## Entorno con Docker Compose

Un único comando levanta API, PostgreSQL y Keycloak.

| Servicio | Descripción |
|---|---|
| `postgres` | PostgreSQL con versión fija. Crea las bases `m3` y `keycloak`. |
| `keycloak` | Keycloak 26.8.1, importa el realm `m3`. |
| `migraciones` y `seed` | Se ejecutan una sola vez: aplican las migraciones y cargan los datos de prueba. |
| `api` | La API de M3, construida con `backend/Dockerfile`. |

Puertos: `5432`, `8081` y `8080`. La API usa el `8080`.

- Los servicios tienen chequeos de salud y `depends_on` con condición.
- Las imágenes tienen versión fija, **nunca `latest`**.
- Las contraseñas y claves se configuran **por variables de entorno**, nunca en el repo. `.env.example` lista todas las variables sin valores reales.
- El `Dockerfile` usa una imagen `python:3.12` de versión fija, corre con un usuario sin privilegios e inicia la API con `uvicorn app.api.main:app --host 0.0.0.0 --port 8080`.

### Arranque rápido

Guía de despliegue local de punta a punta: [DESPLIEGUE.md](./DESPLIEGUE.md).

---

## Testing y CI

Se trabaja con **TDD**: primero un test que falla, después el código mínimo para que pase y, si hace falta, un refactor. Una tarea sin test no está terminada.

### Tipos de test

| Tipo | Carpeta | Qué verifica |
|---|---|---|
| Unitarios | `backend/tests/unitarios/` | Dominio y casos de uso, con repositorios en memoria. |
| API | `backend/tests/api/` | Endpoints, seguridad y errores, con casos de uso simulados y tokens de prueba. |
| Integración | `backend/tests/integracion/` | Repositorios SQL contra PostgreSQL real (Testcontainers). |
| Infraestructura | `backend/tests/infra/` | Bases, esquema, migraciones, seed y realm de Keycloak. |
| Contrato | `backend/tests/contrato/` | Validez y ejemplos del OpenAPI. La suite automática contra respuestas reales queda para Iteración 2. |
| Concurrencia (pendiente) | T104–T106 | Pruebas simultáneas de DNI, patente y habilitación para Iteración 2. |
| Humo automático (pendiente) | T107 | El Compose se verificó manualmente; falta incorporar la prueba al CI. |

### Comandos

```bash
cd backend
uv sync --frozen --all-groups                          # instalar todos los stacks
uv run pytest tests/unitarios --cov=app         # tests unitarios con cobertura
uv run pytest --cov --cov-fail-under=65                 # toda la suite con cobertura mínima
```

**Cobertura:** mínimo **65%** en la API (`fail_under = 65` en `backend/.coveragerc`). El objetivo es estar entre 65% y 70% o más sobre lo implementado.
    

---

## Frontend

Una sola pantalla que muestra el **listado de conductores** consumiendo la API.

- Stack: Next.js 16.4, React y React DOM 19.3, TypeScript 5.9, Node 24 (`.nvmrc`). Tests con Vitest y Testing Library.
- La pantalla (`frontend/src/app/page.tsx`) es un **componente de servidor**: el servidor de Next pide el token a Keycloak y llama a la API, así que las credenciales nunca llegan al navegador.
- El token se pide a `/realms/m3/protocol/openid-connect/token` con concesión de contraseña y se reutiliza hasta su vencimiento.
- Muestra nombre, apellido, DNI y habilitación de cada conductor. Tiene un estado vacío ("No hay conductores") y un estado de error con un mensaje claro.
- Los IDs de conductores y vehículos se manejan como UUID (`string`), igual que en el contrato 3.0.0.

**Variables de entorno** (`frontend/.env.example`): `API_URL`, `KEYCLOAK_URL`, `KEYCLOAK_REALM`, `KEYCLOAK_CLIENT_ID`, `KEYCLOAK_CLIENT_SECRET`, `TEST_USER`, `TEST_PASSWORD`.

**Scripts**

```bash
npm run dev     # correr la pantalla
npm run build
npm run lint
npm run test
```

---

## Integración con otros módulos

Según la consigna, las integraciones clave de M3 son **M1, M4, M5 y M6**. Esta tabla muestra qué aparece hoy en el contrato.

| Módulo | Qué aparece en el contrato | Qué recibimos / qué entregamos |
|---|---|---|
| **M1 - Identidad y Acceso** | Todos los endpoints usan seguridad `bearerAuth` (JWT). | ⚠️ *Por definir.* |
| **M4 - Ubicación y Disponibilidad** | Consulta `GET /conductores/{id_conductor}/estado` y `GET /conductores/{id_conductor}/ubicacion`, con rol `servicio` de solo lectura. | M4 lee estado y ubicación de M3; no hay operaciones de escritura de M4 en el contrato. |
| **M5 - Solicitud y Despacho** | `POST /solicitudes` y `GET /conductores/{id_conductor}/solicitudes`. | M5 envía ofertas con UUID; M3 las guarda y las lista. M5 gestiona la aceptación o el rechazo con `POST /ofertas/{oferta_id}/responder`, fuera de M3. |
| **M2 - Calificaciones** | `POST /conductores/{id_conductor}/calificaciones` y `POST /conductores/{id_conductor}/calificaciones-cliente`. | M2 registra la calificación al conductor; el conductor registra la del cliente. |
| **M6 - Viajes y Ciclo de Vida** | Sin operaciones propias en M3. | El viaje se gestiona en M6; M3 solo guarda calificaciones referidas al `id_viaje` (UUID) y calcula el puntaje promedio. |

Las 19 operaciones propias y sus permisos se definen en [`docs/contract/openapi.yaml`](./docs/contract/openapi.yaml). No se agregan rutas de escritura para M4 ni M6.

---

## Arranque rápido (M3)

El stack completo de M3 (PostgreSQL, Keycloak, migraciones, seed, API y frontend) se levanta con un único `docker-compose.yml` ubicado en la raíz del repositorio.

1. Copiar el archivo de variables y completar **todos** los valores vacíos. No commitear `.env`.

   ```bash
   cp .env.example .env
   ```

   Generar claves con `openssl rand -hex 32`. Se recomienda hexadecimal para que las contraseñas puedan usarse sin URL-encoding dentro de `DATABASE_URL` (el compose la compone a partir de `M3_DB_PASSWORD`).

2. Levantar el stack (la primera vez compila las imágenes de la API y del frontend):

   ```bash
   docker compose up --build
   ```

   El orden está garantizado por healthchecks: PostgreSQL → Keycloak y migraciones → seed → API → frontend. El seed es idempotente y puede volver a ejecutarse sin duplicar datos.

3. Verificar los servicios:

   | Servicio | URL / puerto |
   |---|---|
   | Frontend | http://localhost:3000 |
   | API (salud) | http://localhost:8080/salud |
   | Keycloak | http://localhost:8081 (realm `m3`) |
   | PostgreSQL | localhost:5432 |

   Obtener un token de prueba del operador (cliente confidencial con password grant). Cargar primero las variables en la shell:

   ```bash
   set -a
   . ./.env
   set +a
   curl -s -X POST http://localhost:8081/realms/m3/protocol/openid-connect/token \
     -d grant_type=password \
     -d client_id=m3-api \
     -d client_secret="$KEYCLOAK_M3_CLIENT_SECRET" \
     -d username=operador.m3 \
     -d password="$M3_OPERADOR_PASSWORD"
   ```

4. Ejecutar las pruebas de infraestructura (requieren Docker para las marcadas como `integration`):

   ```bash
   cd backend
   uv sync --all-groups
   uv run pytest tests/infra
   ```

5. Detener el stack. Desde la raíz del repositorio:

   ```bash
   docker compose down
   ```

   Si además querés eliminar el volumen de PostgreSQL y forzar la re-inicialización de las bases, agregá `-v` al final: `docker compose down -v`.

Para ejecutar migraciones o el seed manualmente contra una base existente, desde la raíz del repositorio:

```bash
cd backend
export DATABASE_URL="postgresql+psycopg://m3:CLAVE@localhost:5432/m3"
uv run alembic -c ../infra/migraciones/alembic.ini upgrade head
uv run python ../infra/seed/cargar_datos.py
```

### Integración verificada (22/10/2026)

Se verificaron PostgreSQL, migraciones, seed idempotente, Keycloak con tokens reales y la API en Compose. Se recorrieron las 19 operaciones del contrato y se validaron sus respuestas reales contra OpenAPI, incluidos errores y eventos con ID UUID. El frontend se ejecutó con `npm run dev` y mostró conductores reales.

El frontend también puede levantarse por separado, fuera de Compose, para desarrollar con recarga en caliente (en ese caso conviene bajar el servicio con `docker compose stop frontend`):

```bash
cd frontend
npm ci
cp .env.example .env.local
# Completar con las mismas credenciales usadas en el `.env` de la raíz.
npm run dev
```

Usar `API_URL=http://localhost:8080/api/v1`, `KEYCLOAK_URL=http://localhost:8081`, `KEYCLOAK_REALM=m3`, `KEYCLOAK_CLIENT_ID=m3-api`, el mismo `KEYCLOAK_M3_CLIENT_SECRET`, `TEST_USER=conductor.m3` y la clave `M3_CONDUCTOR_PASSWORD` del `.env` de la raíz. Next protege estas variables en el servidor. Si el puerto 3000 está ocupado, npm informa el puerto alternativo.

El CI instala todos los grupos de dependencias y ejecuta la suite completa con Docker y cobertura mínima del 65 %, la validación del contrato, lint y formato, más lint, tests y build del frontend.

Quedan para Iteración 2 los tests automáticos de contrato contra la API real (T098–T103), concurrencia (T104–T106), humo de Compose en CI (T107), protección de ramas (T108) y las tareas de cierre que siguen sin marcar. La validación manual no reemplaza esas tareas. No se abre una PR a main en esta integración.
