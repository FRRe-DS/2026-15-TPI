# Registro de Decisiones de Arquitectura (ADRs) — Módulo M3

> **Módulo M3 — Conductores y Vehículos | Grupo 15**
>
> **Versión del Contrato OpenAPI:** `v3.0.1`
>
> **Fecha de actualización:** Diciembre 2026

## Índice

* [1. Introducción y Resumen de Decisiones](#1-introducción-y-resumen-de-decisiones)

  * [1.1 Propósito del Registro](#11-propósito-del-registro)

  * [1.2 Matriz Resumen de ADRs](#12-matriz-resumen-de-adrs)

* [2. ADR-001: Adopción de Arquitectura Hexagonal (Puertos y Adaptadores)](#2-adr-001-adopción-de-arquitectura-hexagonal-puertos-y-adaptadores)

* [3. ADR-002: Persistencia Geoespacial con PostgreSQL + PostGIS y Redis GEO](#3-adr-002-persistencia-geoespacial-con-postgresql--postgis-y-redis-geo)

* [4. ADR-003: Control de Concurrencia mediante Bloqueo Pesimista (`SELECT ... FOR UPDATE`)](#4-adr-003-control-de-concurrencia-mediante-bloqueo-pesimista-select--for-update)

* [5. ADR-004: Estandarización de Identificadores a `UUID v4` e Idempotencia por Clave Natural](#5-adr-004-estandarización-de-identificadores-a-uuid-v4-e-idempotencia-por-clave-natural)

* [6. ADR-005: Rate Limiting Distribuido en Redis con Script Lua, `HMAC-SHA256` y Política Fail-Closed](#6-adr-005-rate-limiting-distribuido-en-redis-con-script-lua-hmac-sha256-y-política-fail-closed)

* [7. ADR-006: Patrón Backend-for-Frontend (BFF) en Next.js con Cookies `HttpOnly`](#7-adr-006-patrón-backend-for-frontend-bff-en-nextjs-con-cookies-httponly)

* [8. ADR-007: Observabilidad Unificada con OpenTelemetry y Despliegue Cloud sin Secretos (OIDC)](#8-adr-007-observabilidad-unificada-con-opentelemetry-y-despliegue-cloud-sin-secretos-oidc)

## 1. Introducción y Resumen de Decisiones

### 1.1 Propósito del Registro

Este documento registra las **Decisiones de Arquitectura Significativas (ADRs)** tomadas durante el diseño e implementación del **Módulo M3 (Conductores y Vehículos)**. Cada registro documenta el contexto técnico, las alternativas evaluadas, la decisión adoptada y sus consecuencias positivas y negativas (*trade-offs*).

### 1.2 Matriz Resumen de ADRs

| ID | Título de la Decisión | Estado | Impacto Principal | 
| ----- | ----- | ----- | ----- | 
| **ADR-001** | Arquitectura Hexagonal (Puertos y Adaptadores) | Aceptada | Mantenibilidad, testabilidad pura y desacoplamiento de frameworks. | 
| **ADR-002** | Persistencia Geoespacial Políglota (`PostGIS` + `Redis GEO`) | Aceptada | Latencia sub-milisegundo en telemetría y consultas espaciales indexadas (`GIST`). | 
| **ADR-003** | Bloqueo Pesimista (`SELECT ... FOR UPDATE`) en transiciones críticas | Aceptada | Consistencia fuerte ante condiciones de carrera entre Admin y Despacho (M4). | 
| **ADR-004** | Identificadores `UUID v4` e Idempotencia por clave natural (`viaje_id`) | Aceptada | Interoperabilidad distribuida entre M1–M6 y tolerancia a reintentos de red. | 
| **ADR-005** | Rate Limiting en Redis (`Lua` + `HMAC-SHA256` + *Fail-Closed*) | Aceptada | Protección anti-abuso distribuida sin almacenar PII en memoria. | 
| **ADR-006** | Patrón BFF en Next.js con Cookies `HttpOnly` | Aceptada | Eliminación de exposición de tokens JWT frente a ataques XSS en el navegador. | 
| **ADR-007** | Observabilidad `OpenTelemetry` y CI/CD con `OIDC` en Azure | Aceptada | Trazabilidad distribuida end-to-end y despliegue cloud sin credenciales estáticas. | 

## 2. ADR-001: Adopción de Arquitectura Hexagonal (Puertos y Adaptadores)

* **Estado:** Aceptada

* **Contexto:** M3 concentra reglas de negocio legales y operativas complejas (vigencia de licencias, pólizas de seguro, antigüedad vehicular, estados operativos) que evolucionan con frecuencia, además de interactuar con múltiples clientes externos (M4, M5, M6 y el panel web). Acoplar estas reglas directamente a `FastAPI` o `SQLAlchemy` dificultaría las pruebas unitarias y cualquier futura migración tecnológica.

* **Alternativas consideradas:**

  1. *Arquitectura en 3 capas tradicional (Router $\rightarrow$ Service $\rightarrow$ ORM):* Simple inicialmente, pero tiende a filtrar modelos de SQLAlchemy hacia la lógica de negocio y exige base de datos para testear reglas.

  2. *Arquitectura Hexagonal (Puertos y Adaptadores):* Aísla el núcleo (`app/dominio` y `app/aplicacion`) mediante interfaces abstractas (`ABC`), relegando FastAPI, PostgreSQL y Redis a adaptadores intercambiables.

* **Decisión:** Adoptar **Arquitectura Hexagonal** con regla de dependencia estricta hacia el interior (`api` $\rightarrow$ `aplicacion` $\rightarrow$ `dominio` $\leftarrow$ `infraestructura`).

* **Consecuencias:**

  * *Positivas:* Los tests de dominio corren en memoria en menos de $2\text{ s}$ sin infraestructura externa; las reglas de elegibilidad son explícitas y auditables.

  * *Negativas / Trade-offs:* Mayor cantidad de archivos y mapeo explícito entre modelos ORM (`infraestructura`), entidades (`dominio`) y esquemas HTTP (`api`).

## 3. ADR-002: Persistencia Geoespacial con PostgreSQL + PostGIS y Redis GEO

* **Estado:** Aceptada

* **Contexto:** El módulo M4 (Despacho) consulta continuamente conductores elegibles dentro de un radio geográfico (`GET /conductores/elegibles`), mientras que los dispositivos de los conductores envían actualizaciones GPS de alta frecuencia (`PATCH /conductores/{id}/ubicacion`).

* **Alternativas consideradas:**

  1. *Cálculo de distancia Haversine en Python sobre filas en PostgreSQL:* No escala; obliga a leer y calcular distancias en CPU para todos los conductores activos (*full table scan*).

  2. *Solo PostgreSQL + PostGIS:* Excelente precisión espacial, pero sometería al disco de PostgreSQL a miles de escrituras por minuto por telemetría efímera.

  3. *Persistencia políglota (`PostGIS` + `Redis GEO`):* Combina índices espaciales `GIST` (`SRID 4326`) en PostgreSQL para consultas complejas con `GEOADD`/`GEOSEARCH` en Redis para ingestión de telemetría en memoria.

* **Decisión:** Implementar **PostGIS 3.4** (`Geometry(POINT, 4326)` con índice `GIST` y proyección `Geography`) como fuente de verdad consolidada y **Redis 7** como caché de telemetría de baja latencia.

* **Consecuencias:**

  * *Positivas:* Búsquedas geodésicas precisas en metros (`ST_DWithin`) en milisegundos y descarga significativa de IOPS en PostgreSQL.

  * *Negativas / Trade-offs:* Requiere mantener sincronización eventual controlada entre la posición en Redis y la última ubicación consolidada en PostgreSQL.

## 4. ADR-003: Control de Concurrencia mediante Bloqueo Pesimista (`SELECT ... FOR UPDATE`)

* **Estado:** Aceptada

* **Contexto:** Sobre un mismo conductor pueden concurrir operaciones críticas simultáneas: por ejemplo, un `ADMIN` ejecutando `POST /conductores/{id}/habilitacion` para inhabilitarlo por documentación vencida, mientras `M4` intenta transicionar su estado operativo a `en_viaje` al asignarle un pasajero.

* **Alternativas consideradas:**

  1. *Sin bloqueo explícito (aislamiento `READ COMMITTED` por defecto):* Expone el sistema a *Lost Updates* y estados inconsistentes (un conductor inhabilitado quedando `en_viaje`).

  2. *Bloqueo optimista con columna `version`:* Obliga a implementar bucles de reintento complejos en cada cliente o caso de uso ante colisiones.

  3. *Bloqueo pesimista a nivel de fila (`SELECT ... FOR UPDATE`):* Serializa únicamente las transacciones que compiten por el mismo `conductor_id` dentro de una transacción corta.

* **Decisión:** Utilizar `.with_for_update()` en SQLAlchemy sobre la fila de `conductores` en todas las transiciones de habilitación, estado operativo y cambio de vehículo activo.

* **Consecuencias:**

  * *Positivas:* Garantía determinista de consistencia ACID sin necesidad de lógica de reintento en clientes externos.

  * *Negativas / Trade-offs:* Ligera contención si múltiples procesos intentan modificar exactamente al mismo conductor en el mismo milisegundo (impacto despreciable en la práctica dado que las transacciones duran pocos milisegundos).

## 5. ADR-004: Estandarización de Identificadores a `UUID v4` e Idempotencia por Clave Natural

* **Estado:** Aceptada (implementada en la evolución hacia contrato `v2.0.0` y consolidada en `v3.0.1`)

* **Contexto:** Inicialmente los identificadores autoincrementales (`INTEGER`) exponían el volumen de registros de la plataforma (enumeración trivial) y dificultaban la correlación directa con los `usuario_id` emitidos por M1. Además, las notificaciones de calificaciones desde M6 y consultas en lote desde M4 pueden reintentarse ante fallos transitorios de red.

* **Alternativas consideradas:**

  1. *Mantener IDs enteros secuenciales:* Vulnerable a enumeración secuencial y acoplado a secuencias de base de datos.

  2. *Migrar todas las claves primarias y foráneas a `UUID v4` + claves de idempotencia (`viaje_id`):* Identificadores opacos globalmente únicos y operaciones seguras ante reintentos.

* **Decisión:** Estandarizar todas las entidades del contrato a **`UUID v4`** y exigir `viaje_id` único (`UNIQUE` / `ON CONFLICT DO NOTHING`) en `historial_calificaciones`, soportando además endpoints en lote (`POST /conductores/ofertas/lote`).

* **Consecuencias:**

  * *Positivas:* Elimina enumeración de IDs, simplifica la integración con M1/M4/M6 y garantiza que reintentos de red jamás dupliquen calificaciones ni alteren promedios.

  * *Negativas / Trade-offs:* Claves primarias de 16 bytes (frente a 4/8 bytes de enteros), totalmente asumible para el volumen esperado.

## 6. ADR-005: Rate Limiting Distribuido en Redis con Script Lua, `HMAC-SHA256` y Política Fail-Closed

* **Estado:** Aceptada

* **Contexto:** Al escalar horizontalmente múltiples réplicas del contenedor `m3-api`, un limitador de tasa en memoria local de Python pierde estado compartido. Asimismo, almacenar direcciones IP crudas en Redis implica riesgos de privacidad (PII), y permitir tráfico sin control si Redis cae podría saturar PostgreSQL.

* **Alternativas consideradas:**

  1. *Limitador en memoria por proceso (`slowapi` local):* Inconsistente entre múltiples réplicas en Azure Container Apps.

  2. *Rate limiting en Redis con política Fail-Open:* Si Redis cae, deja pasar todo el tráfico sin restricción hacia la base de datos.

  3. *Sliding Window atómico en Redis vía script `Lua` + hash `HMAC-SHA256` + `Fail-Closed`:* Atomicidad en Redis, cero PII almacenada y protección defensiva (`503`) ante indisponibilidad de Redis.

* **Decisión:** Implementar `app/api/rate_limit.py` mediante ventana deslizante en Redis ejecutada con script **Lua**, anonimizando el identificador de cliente (`sub` o IP) con **`HMAC-SHA256`** y operando bajo política **fail-closed** (`503 Service Unavailable`).

* **Consecuencias:**

  * *Positivas:* Precisión exacta bajo alta concurrencia distribuida, cumplimiento de privacidad (sin IPs en texto plano) y protección de PostgreSQL frente a cascadas de fallos.

  * *Negativas / Trade-offs:* Redis pasa a ser una dependencia crítica en la ruta de solicitudes protegidas (mitigado mediante sondas de salud y alta disponibilidad en Azure Cache for Redis).

## 7. ADR-006: Patrón Backend-for-Frontend (BFF) en Next.js con Cookies `HttpOnly`

* **Estado:** Aceptada

* **Contexto:** El panel operativo web necesita consumir la API REST de M3 autenticándose mediante tokens JWT emitidos por M1. Guardar el JWT en `localStorage` expone la sesión al robo ante cualquier vulnerabilidad XSS en dependencias de frontend.

* **Alternativas consideradas:**

  1. *SPA pura consumiendo directamente FastAPI con JWT en `localStorage`:* Simple, pero vulnerable a exfiltración de tokens vía JavaScript.

  2. *Proxy BFF en Next.js App Router (`/api/proxy/[...path]`) con cookies `HttpOnly`:* El navegador solo manipula cookies inaccesibles para JS y el servidor Next.js inyecta el header `Authorization: Bearer`.

* **Decisión:** Implementar el proxy BFF en `frontend/src/app/api/proxy/[...path]/route.ts` utilizando cookies `HttpOnly`, `Secure` y `SameSite=Lax`.

* **Consecuencias:**

  * *Positivas:* Blindaje efectivo contra robo de tokens por XSS, ocultamiento de la topología interna del backend y propagación centralizada de cabeceras de trazabilidad (`X-Request-ID`).

  * *Negativas / Trade-offs:* Agrega un salto de red interno de baja latencia entre el servidor Next.js y FastAPI.

## 8. ADR-007: Observabilidad Unificada con OpenTelemetry y Despliegue Cloud sin Secretos (OIDC)

* **Estado:** Aceptada

* **Contexto:** En un ecosistema de microservicios (M1–M6), diagnosticar latencias o fallos entre el frontend, FastAPI, PostgreSQL y Redis requiere correlación de trazas y métricas de negocio. Además, el pipeline de despliegue hacia Azure debía evitar credenciales de larga duración almacenadas en GitHub Secrets.

* **Alternativas consideradas:**

  1. *Logs de texto plano y credenciales estáticas (Service Principal Secret) en GitHub:* Difícil correlación entre servicios y riesgo de expiración o filtración de secretos.

  2. *Instrumentación OpenTelemetry (OTLP) + autenticación federada OpenID Connect (OIDC):* Estándar abierto independiente de proveedor y tokens efímeros por ejecución de workflow.

* **Decisión:** Instrumentar el backend con **OpenTelemetry** (`traces`, histogramas `m3.driver.*.duration` y logs JSON con `trace_id`) compatible con el stack local (`compose.observability.yaml`) y configurar `.github/workflows/deploy-azure.yml` con **OIDC** hacia Azure Container Apps.

* **Consecuencias:**

  * *Positivas:* Diagnóstico inmediato de cuellos de botella por `trace_id` y postura de seguridad DevSecOps sin rotación manual de secretos de despliegue.

  * *Negativas / Trade-offs:* Requiere mantener sincronizada la configuración del colector OTLP entre entornos local y productivo.