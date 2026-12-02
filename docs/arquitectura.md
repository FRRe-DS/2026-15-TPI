# Arquitectura del Sistema — Módulo M3

> **Módulo M3 — Conductores y Vehículos | Grupo 15**  
> **Versión del Contrato OpenAPI:** `v3.0.1`  
> **Fecha de actualización:** Diciembre 2026  

---

## Índice

- [1. Visión General y Contexto del Sistema](#1-visión-general-y-contexto-del-sistema)
  - [1.1 Propósito y Alcance de M3](#11-propósito-y-alcance-de-m3)
  - [1.2 Fronteras e Integración con el Ecosistema (M1–M6)](#12-fronteras-e-integración-con-el-ecosistema-m1m6)
- [2. Estilo Arquitectónico y Regla de Dependencia](#2-estilo-arquitectónico-y-regla-de-dependencia)
  - [2.1 Arquitectura Hexagonal (Puertos y Adaptadores)](#21-arquitectura-hexagonal-puertos-y-adaptadores)
  - [2.2 Diagrama UML de Paquetes y Capas](#22-diagrama-uml-de-paquetes-y-capas)
- [3. Estructura de Componentes y Módulos](#3-estructura-de-componentes-y-módulos)
  - [3.1 Backend Core (`FastAPI`)](#31-backend-core-fastapi)
  - [3.2 Frontend Operativo (`Next.js App Router + BFF`)](#32-frontend-operativo-nextjs-app-router--bff)
  - [3.3 Controles Transversales: Rate Limiting y Observabilidad](#33-controles-transversales-rate-limiting-y-observabilidad)
- [4. Flujos Críticos de Ejecución](#4-flujos-críticos-de-ejecución)
  - [4.1 Habilitación de Conductor con Control de Concurrencia](#41-habilitación-de-conductor-con-control-de-concurrencia)
  - [4.2 Diagrama UML de Secuencia](#42-diagrama-uml-de-secuencia)
- [5. Arquitectura de Despliegue e Infraestructura](#5-arquitectura-de-despliegue-e-infraestructura)
  - [5.1 Entorno Local Contenerizado (`Docker Compose`)](#51-entorno-local-contenerizado-docker-compose)
  - [5.2 Topología Cloud (`Azure Container Apps`)](#52-topología-cloud-azure-container-apps)
  - [5.3 Diagrama UML de Despliegue](#53-diagrama-uml-de-despliegue)

---

## 1. Visión General y Contexto del Sistema

### 1.1 Propósito y Alcance de M3

El **Módulo M3 (Conductores y Vehículos)** gestiona de manera integral el ciclo de vida de los conductores, la verificación de sus licencias de conducir, la inscripción y control técnico de sus vehículos, la gestión de pólizas de seguro y el seguimiento de su estado operativo en tiempo real (`disponible`, `en_viaje`, `desconectado`) junto con su geolocalización.

Asimismo, M3 actúa como el **motor de elegibilidad operativa** de la plataforma: evalúa determinísticamente si un conductor cumple con la totalidad de los requisitos legales, documentales y técnicos antes de habilitarlo para recibir o aceptar viajes.

### 1.2 Fronteras e Integración con el Ecosistema (M1–M6)

M3 opera como un microservicio desacoplado con base de datos propia, interactuando con el resto de los módulos de la plataforma mediante contratos REST versionados (`OpenAPI v3.0.1`):

| Módulo | Relación con M3 | Intercambio Principal |
| :--- | :--- | :--- |
| **M1 — Identidad y Accesos** | Proveedor de identidad | Emite los tokens `JWT` (`RS256` / `HS256`) validados por M3 para extraer `sub` (UUID del usuario) y `rol` (`ADMIN`, `CONDUCTOR`, `SISTEMA`). |
| **M2 — Pasajeros** | Consumidor indirecto | Consulta perfiles públicos y reputación consolidada de conductores asignados a un viaje. |
| **M4 — Despacho y Viajes** | Consumidor directo | Consulta conductores elegibles/cercanos (`/conductores/elegibles`), consulta disponibilidad por lotes (`POST /conductores/ofertas/lote`) y notifica transiciones de estado (`disponible` $\leftrightarrow$ `en_viaje`). |
| **M5 — Tarifas y Pagos** | Consumidor directo | Verifica vigencia documental y estado de habilitación antes de procesar liquidaciones. |
| **M6 — Calificaciones** | Productor de eventos / REST | Envía calificaciones de viajes finalizados hacia `POST /conductores/{id}/calificaciones` (con soporte de procesamiento en lote e idempotencia). |

---

## 2. Estilo Arquitectónico y Regla de Dependencia

### 2.1 Arquitectura Hexagonal (Puertos y Adaptadores)

El backend de M3 implementa **Arquitectura Hexagonal (Ports & Adapters)** combinada con principios de **Domain-Driven Design (DDD)** táctico. El objetivo principal es aislar completamente las reglas de negocio y las invariantes del dominio respecto de los detalles de transporte HTTP, motores de persistencia o librerías externas.

```
  [ Adaptadores Primarios ]         [ Núcleo de Negocio ]          [ Adaptadores Secundarios ]
  ┌────────────────────────┐      ┌───────────────────────┐      ┌───────────────────────────┐
  │  FastAPI Routers       │─────▶│  Casos de Uso         │─────▶│  Puertos (Interfaces)     │
  │  Rate Limiter / JWT    │      │  (Capa Aplicación)    │      │  Repositorios / Caché     │
  └────────────────────────┘      └───────────┬───────────┘      └─────────────┬─────────────┘
                                              │                                │
                                              ▼                                ▼
                                  ┌───────────────────────┐      ┌───────────────────────────┐
                                  │  Entidades y Reglas   │      │  PostgreSQL + PostGIS     │
                                  │  (Capa Dominio Pura)  │      │  Redis / OpenTelemetry    │
                                  └───────────────────────┘      └───────────────────────────┘
```

**Regla estricta de dependencia:**  
Todas las dependencias apuntan hacia el interior (`api` $\rightarrow$ `aplicacion` $\rightarrow$ `dominio` $\leftarrow$ `infraestructura`). La capa `dominio` no importa módulos de `FastAPI`, `SQLAlchemy`, `Pydantic` ni drivers de infraestructura; únicamente utiliza tipos estándar de Python (`dataclasses`, `enum`, `uuid`, `datetime`, `decimal`).

### 2.2 Diagrama UML de Paquetes y Capas

> **Recurso visual para exposición:** `diagramas/m3_arquitectura_capas.png`

![Diagrama UML de Paquetes y Capas — Módulo M3](diagramas/m3_arquitectura_capas.png)

*(Nota: El diagrama ilustra los cuatro paquetes principales de `backend/app/`, destacando las interfaces abstractas definidas en `aplicacion/puertos/` y sus implementaciones concretas en `infraestructura/persistencia/` y `infraestructura/cache/`).*

---

## 3. Estructura de Componentes y Módulos

### 3.1 Backend Core (`FastAPI`)

El servicio backend está organizado bajo `backend/app/` con responsabilidades claramente delimitadas:

* **`app/dominio/`**:
  * `entidades.py`: Entidades centrales con identidad propia (`Conductor`, `Vehiculo`, `LicenciaConducir`, `DocumentoVehicular`, `PolizaSeguro`, `AuditoriaHabilitacion`, `HistorialCalificacion`).
  * `objetos_valor.py`: Value Objects inmutables (`Coordenada`, `Patente`, `NumeroLicencia`, `RangoVigencia`).
  * `servicios_dominio.py`: `EvaluadorElegibilidad`, servicio puro que evalúa las 7 reglas de negocio necesarias para que un conductor pueda ser habilitado.
  * `excepciones.py`: Jerarquía de excepciones de dominio (`ErrorDominio`, `ReglaNegocioViolada`, `RecursoNoEncontrado`, `ConflictoEstado`, `AccesoDenegado`).
* **`app/aplicacion/`**:
  * `puertos/`: Contratos abstractos (`RepositorioConductores`, `RepositorioVehiculos`, `RepositorioAuditorias`, `CacheUbicaciones`, `UnidadDeTrabajo`).
  * `servicios/`: Casos de uso orquestadores (`ServicioConductores`, `ServicioVehiculos`, `ServicioDocumentos`, `ServicioUbicacion`, `ServicioCalificaciones`).
  * `dtos.py`: Estructuras de entrada/salida desacopladas de los esquemas HTTP.
* **`app/infraestructura/`**:
  * `persistencia/modelos.py`: Modelos ORM de SQLAlchemy 2.0 con mapeo geoespacial (`GeoAlchemy2` / `Geometry(POINT, 4326)`).
  * `persistencia/repositorios.py`: Implementaciones concretas con soporte para bloqueo pesimista (`with_for_update()`), consultas espaciales (`ST_DWithin`, `ST_Distance`) y dedup de idempotencia.
  * `cache/redis_ubicaciones.py`: Almacenamiento efímero de coordenadas de alta frecuencia (`GEOADD` / `GEOSEARCH`) con TTL automático.
  * `observabilidad.py`: Instrumentación OpenTelemetry (trazas, métricas custom e inyección de `trace_id` en logs JSON).
* **`app/api/`**:
  * `main.py`: Inicialización de FastAPI, manejadores globales de excepciones RFC 7807 / JSON estructurado y ciclo de vida (`lifespan`).
  * `dependencias.py`: Inyección de dependencias por request (sesión de BD, `UnidadDeTrabajo`, validación de JWT y RBAC).
  * `rate_limit.py`: Middleware/dependencia de limitación de tasa distribuida sobre Redis.
  * `routers/`: Endpoints REST agrupados por recurso (`conductores`, `vehiculos`, `documentos`, `ubicacion`, `calificaciones`, `salud`).

### 3.2 Frontend Operativo (`Next.js App Router + BFF`)

La interfaz web (`frontend/`) provee un panel operativo para administradores de flota y conductores, estructurado bajo el patrón **Backend-for-Frontend (BFF)**:

* **App Router (`src/app/`)**: Vistas protegidas según rol (`ADMIN` para auditoría, aprobación documental y monitoreo de flota; `CONDUCTOR` para autogestión de perfil, carga de documentación y estado operativo).
* **Proxy BFF (`src/app/api/proxy/[...path]/route.ts`)**: Intermediario server-side que inyecta cabeceras de trazabilidad (`X-Request-ID`), gestiona cookies `HttpOnly` de sesión y reenvía las peticiones hacia el backend FastAPI sin exponer secretos al navegador.
* **Cliente Tipado (`src/lib/api.ts`)**: Contrato estricto alineado con `openapi.yaml` (`v3.0.1`).

### 3.3 Controles Transversales: Rate Limiting y Observabilidad

1. **Rate Limiting Distribuido (`app/api/rate_limit.py`)**:
   * Implementado mediante **ventana deslizante (Sliding Window)** ejecutada atómicamente en Redis a través de un script **Lua**.
   * Identifica clientes combinando el `sub` del JWT (si está autenticado) o la IP de origen, aplicando hash criptográfico **`HMAC-SHA256`** con *pepper* secreto para evitar almacenar PII en Redis.
   * Opera bajo política **fail-closed**: si Redis no responde en endpoints críticos, retorna `503 Service Unavailable` con cabecera `Retry-After` para proteger la base de datos ante picos de tráfico.
2. **Observabilidad End-to-End (`app/infraestructura/observabilidad.py`)**:
   * **Trazabilidad:** Propagación de contexto W3C (`traceparent`) entre Frontend, FastAPI, SQLAlchemy y Redis.
   * **Métricas de Negocio:** Histogramas y contadores OpenTelemetry (`m3.driver.eligibility.duration`, `m3.driver.location.updates`, `m3.http.requests`).
   * **Logs Estructurados:** Salida en JSON enriquecida automáticamente con `trace_id`, `span_id` y `request_id`.

---

## 4. Flujos Críticos de Ejecución

### 4.1 Habilitación de Conductor con Control de Concurrencia

El cambio de estado de habilitación (`POST /api/v1/conductores/{conductor_id}/habilitacion`) constituye la operación más crítica del módulo. Para evitar condiciones de carrera (por ejemplo, que un documento venza o sea rechazado en paralelo mientras un administrador aprueba al conductor), el flujo ejecuta:

1. **Autenticación y Autorización:** Validación del token JWT y verificación del rol `ADMIN`.
2. **Bloqueo Pesimista:** Apertura de transacción en PostgreSQL y adquisición de lock exclusivo sobre la fila del conductor (`SELECT ... FOR UPDATE`).
3. **Evaluación de Dominio:** Carga del agregado completo (licencia, vehículos activos, pólizas vigentes) y ejecución de `EvaluadorElegibilidad.evaluar()`.
4. **Persistencia Atómica y Auditoría:** Actualización del estado (`habilitado` / `inhabilitado`) y registro inmutable en `auditorias_habilitacion` dentro de la misma transacción (`commit`).

### 4.2 Diagrama UML de Secuencia

> **Recurso visual para exposición:** `diagramas/m3_secuencia_habilitacion.png`

![Diagrama UML de Secuencia — Habilitación de Conductor](diagramas/m3_secuencia_habilitacion.png)

*(Nota: El diagrama detalla la interacción temporal entre el Cliente/BFF, el Middleware de Rate Limit, `RouterConductores`, `ServicioConductores`, `EvaluadorElegibilidad` y `PostgreSQL` con bloqueo `FOR UPDATE`).*

---

## 5. Arquitectura de Despliegue e Infraestructura

### 5.1 Entorno Local Contenerizado (`Docker Compose`)

El repositorio provee un entorno reproducible mediante `compose.yaml` y una extensión opcional de observabilidad (`compose.observability.yaml`):

* **`m3-api`**: Contenedor Python 3.12 con Uvicorn ejecutando FastAPI (puerto `8000`).
* **`m3-frontend`**: Contenedor Node 20 ejecutando Next.js (puerto `3000`).
* **`m3-postgres`**: PostgreSQL 16 con extensión **PostGIS 3.4** para índices espaciales GIST (puerto `5432`).
* **`m3-redis`**: Redis 7 Alpine utilizado para caché geoespacial (`GEO`), idempotencia y rate limiting (puerto `6379`).
* **Stack de Observabilidad (opcional)**: OpenTelemetry Collector, Tempo (trazas), Prometheus (métricas), Loki (logs) y Grafana (puerto `3001`).

### 5.2 Topología Cloud (`Azure Container Apps`)

En el entorno productivo desplegado mediante GitHub Actions (`.github/workflows/deploy-azure.yml`):

* **Autenticación CI/CD sin secretos estáticos:** Despliegue mediante **OpenID Connect (OIDC)** entre GitHub Actions y Microsoft Entra ID.
* **Registro de Imágenes:** Imágenes Docker inmutables almacenadas en **Azure Container Registry (ACR)** etiquetadas por SHA de commit.
* **Cómputo Serverless:** Ejecución escalable de `m3-api` y `m3-frontend` sobre **Azure Container Apps** con autoescalado HTTP, sondas de salud (`/api/v1/salud/vivo` y `/api/v1/salud/listo`) y secretos gestionados en Azure Key Vault / Environment Secrets.

### 5.3 Diagrama UML de Despliegue

> **Recurso visual para exposición:** `diagramas/m3_despliegue.png`

![Diagrama UML de Despliegue — Entorno Contenerizado y Cloud](diagramas/m3_despliegue.png)