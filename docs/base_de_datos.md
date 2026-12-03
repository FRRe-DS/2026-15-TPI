# Base de Datos y Persistencia — Módulo M3

> **Módulo M3 — Conductores y Vehículos | Grupo 15**
>
> **Versión del Contrato OpenAPI:** `v3.0.1`
>
> **Fecha de actualización:** Diciembre 2026

## Índice

* [1. Estrategia de Persistencia Políglota](#1-estrategia-de-persistencia-políglota)
  * [1.1 Separación de Cargas: Transaccional vs. Efímera](#11-separación-de-cargas-transaccional-vs-efímera)
  * [1.2 Extensiones y Estándares Espaciales (`PostGIS` / `SRID 4326`)](#12-extensiones-y-estándares-espaciales-postgis--srid-4326)
* [2. Modelo Entidad-Relación (DER)](#2-modelo-entidad-relación-der)
  * [2.1 Diagrama UML / Entidad-Relación](#21-diagrama-uml--entidad-relación)
  * [2.2 Relaciones y Cardinalidades](#22-relaciones-y-cardinalidades)
* [3. Diccionario de Datos y Esquema Físico (`PostgreSQL 16`)](#3-diccionario-de-datos-y-esquema-físico-postgresql-16)
  * [3.1 Tabla `conductores`](#31-tabla-conductores)
  * [3.2 Tabla `licencias_conducir`](#32-tabla-licencias_conducir)
  * [3.3 Tabla `vehiculos`](#33-tabla-vehiculos)
  * [3.4 Tabla `documentos_vehiculares` y `polizas_seguro`](#34-tabla-documentos_vehiculares-y-polizas_seguro)
  * [3.5 Tabla `auditorias_habilitacion`](#35-tabla-auditorias_habilitacion)
  * [3.6 Tabla `historial_calificaciones`](#36-tabla-historial_calificaciones)
* [4. Indexación Espacial, Restricciones e Integridad](#4-indexación-espacial-restricciones-e-integridad)
  * [4.1 Índices Espaciales `GIST` y Búsquedas por Radio (`ST_DWithin`)](#41-índices-espaciales-gist-y-búsquedas-por-radio-st_dwithin)
  * [4.2 Restricciones de Integridad y Unicidad Parcial](#42-restricciones-de-integridad-y-unicidad-parcial)
  * [4.3 Idempotencia en Calificaciones y Lotes](#43-idempotencia-en-calificaciones-y-lotes)
* [5. Gestión de Concurrencia y Transacciones](#5-gestión-de-concurrencia-y-transacciones)
  * [5.1 Bloqueo Pesimista (`SELECT ... FOR UPDATE`)](#51-bloqueo-pesimista-select--for-update)
  * [5.2 Patrón Unit of Work (`SQLAlchemy 2.0 Async`)](#52-patrón-unit-of-work-sqlalchemy-20-async)
* [6. Almacenamiento en Memoria (`Redis 7`)](#6-almacenamiento-en-memoria-redis-7)
* [7. Versionado de Esquema con `Alembic`](#7-versionado-de-esquema-con-alembic)

---

## 1. Estrategia de Persistencia Políglota

### 1.1 Separación de Cargas: Transaccional vs. Efímera

El módulo M3 divide su capa de datos en dos motores especializados para equilibrar **consistencia ACID fuerte** en datos legales/operativos con **baja latencia y alto throughput** en telemetría geoespacial y control de tráfico:

| Motor | Rol en M3 | Tipo de Datos Persistidos | Garantías |
| :--- | :--- | :--- | :--- |
| **PostgreSQL 16 + PostGIS 3.4** | Fuente de verdad (System of Record) | Conductores, licencias, vehículos, pólizas, auditorías de habilitación, historial de calificaciones y última ubicación consolidada. | ACID, claves foráneas estrictas, bloqueo pesimista (`FOR UPDATE`) e índices espaciales `GIST`. |
| **Redis 7 Alpine** | Almacén efímero y coordinación distribuida | Coordenadas de telemetría en tiempo real (`GEO`), ventanas deslizantes de Rate Limiting (scripts Lua) y claves de deduplicación rápida. | Expiración automática (`TTL`), operaciones atómicas en memoria ($O(\log N)$ en índices geo). |

### 1.2 Extensiones y Estándares Espaciales (`PostGIS` / `SRID 4326`)

* Todas las columnas geográficas utilizan el sistema de referencia espacial **WGS 84 (`SRID 4326`)**, estándar GPS compatible con longitudes y latitudes en grados decimales (`POINT(longitud latitud)`).
* Para cálculos métricos exactos sobre la superficie terrestre (radios de búsqueda de conductores cercanos en metros), las consultas proyectan la geometría a tipo `Geography` (`ST_DWithin(ubicacion::geography, punto::geography, radio_metros)`), evitando distorsiones por latitud.

---

## 2. Modelo Entidad-Relación (DER)

### 2.1 Diagrama UML / Entidad-Relación

> **Recurso visual:** `diagramas/m3_modelo_der.png`

![DER — Módulo M3](diagramas/m3_modelo_der.png)

*(Nota: El diagrama representa el modelo físico normalizado en 3FN de PostgreSQL, destacando claves primarias `UUID v4`, claves foráneas, columnas espaciales `Geometry(POINT, 4326)` y tablas de auditoría inmutables).*

### 2.2 Relaciones y Cardinalidades

* **`conductores` (1) $\longrightarrow$ (0..1) `licencias_conducir`**: Cada conductor posee una única licencia de conducir activa registrada en el sistema (`conductor_id` con restricción `UNIQUE`).
* **`conductores` (1) $\longrightarrow$ (0..N) `vehiculos`**: Un conductor puede registrar múltiples vehículos, pero solo **uno** puede estar marcado como `es_activo = true` simultáneamente (garantizado mediante índice único parcial).
* **`vehiculos` (1) $\longrightarrow$ (0..N) `documentos_vehiculares`**: Almacena cédula verde/azul, VTV/RTO y habilitación municipal.
* **`vehiculos` (1) $\longrightarrow$ (0..N) `polizas_seguro`**: Historial y póliza vigente de responsabilidad civil/transporte de pasajeros.
* **`conductores` (1) $\longrightarrow$ (0..N) `auditorias_habilitacion`**: Registro inmutable (*append-only*) de cada cambio de estado de habilitación, actor responsable y motivos de rechazo/aprobación.
* **`conductores` (1) $\longrightarrow$ (0..N) `historial_calificaciones`**: Registro idempotente de calificaciones recibidas desde M6 (`viaje_id` único).

---

## 3. Diccionario de Datos y Esquema Físico (`PostgreSQL 16`)

### 3.1 Tabla `conductores`

Entidad raíz del agregado. Centraliza la identidad vinculada a M1, el estado administrativo (`habilitado`) y el estado operativo en tiempo real (`estado_operativo`).

| Columna | Tipo PostgreSQL | Nulabilidad | Default / Constraint | Descripción |
| :--- | :--- | :--- | :--- | :--- |
| `id` | `UUID` | `NOT NULL` | `PRIMARY KEY` (`uuid4`) | Identificador único del conductor en M3. |
| `usuario_id` | `UUID` | `NOT NULL` | `UNIQUE` | Identificador `sub` proveniente del módulo M1 (Auth). |
| `nombre` | `VARCHAR(100)` | `NOT NULL` | — | Nombre de pila del conductor. |
| `apellido` | `VARCHAR(100)` | `NOT NULL` | — | Apellido del conductor. |
| `dni` | `VARCHAR(20)` | `NOT NULL` | `UNIQUE` | Documento Nacional de Identidad normalizado. |
| `telefono` | `VARCHAR(30)` | `NOT NULL` | — | Teléfono de contacto operativo. |
| `habilitado` | `BOOLEAN` | `NOT NULL` | `FALSE` | Indica si aprobó la evaluación documental y legal. |
| `estado_operativo` | `VARCHAR(20)` | `NOT NULL` | `'desconectado'` | Enum: `'disponible'`, `'en_viaje'`, `'desconectado'`. |
| `ubicacion` | `GEOMETRY(POINT, 4326)` | `NULL` | Índice `GIST` | Última coordenada GPS consolidada (`lon`, `lat`). |
| `ubicacion_actualizada_en` | `TIMESTAMPTZ` | `NULL` | — | Timestamp UTC del último reporte de posición. |
| `calificacion_promedio` | `NUMERIC(3,2)` | `NOT NULL` | `5.00` | Promedio ponderado/acumulado de reputación (`1.00`–`5.00`). |
| `total_viajes_calificados` | `INTEGER` | `NOT NULL` | `0` | Contador acumulado para cálculo incremental $O(1)$ del promedio. |
| `creado_en` | `TIMESTAMPTZ` | `NOT NULL` | `now()` | Fecha de alta en el sistema. |
| `actualizado_en` | `TIMESTAMPTZ` | `NOT NULL` | `now()` | Última modificación del registro. |

### 3.2 Tabla `licencias_conducir`

| Columna | Tipo PostgreSQL | Nulabilidad | Default / Constraint | Descripción |
| :--- | :--- | :--- | :--- | :--- |
| `id` | `UUID` | `NOT NULL` | `PRIMARY KEY` | Identificador único de la licencia. |
| `conductor_id` | `UUID` | `NOT NULL` | `FK -> conductores.id`, `UNIQUE` | Relación 1:1 con el conductor titular. |
| `numero_licencia` | `VARCHAR(40)` | `NOT NULL` | `UNIQUE` | Número oficial de licencia nacional/provincial. |
| `categoria` | `VARCHAR(10)` | `NOT NULL` | — | Categoría habilitante (ej. `D1`, `D2`, `B1`). |
| `fecha_emision` | `DATE` | `NOT NULL` | — | Fecha de otorgamiento. |
| `fecha_vencimiento` | `DATE` | `NOT NULL` | `CHECK (fecha_vencimiento > fecha_emision)` | Fecha de expiración legal. |
| `estado_verificacion` | `VARCHAR(20)` | `NOT NULL` | `'pendiente'` | Enum: `'pendiente'`, `'aprobado'`, `'rechazado'`. |
| `observaciones` | `TEXT` | `NULL` | — | Motivo de rechazo o notas del auditor. |

### 3.3 Tabla `vehiculos`

| Columna | Tipo PostgreSQL | Nulabilidad | Default / Constraint | Descripción |
| :--- | :--- | :--- | :--- | :--- |
| `id` | `UUID` | `NOT NULL` | `PRIMARY KEY` | Identificador único del vehículo. |
| `conductor_id` | `UUID` | `NOT NULL` | `FK -> conductores.id` | Conductor propietario/asignado. |
| `patente` | `VARCHAR(15)` | `NOT NULL` | `UNIQUE` | Dominio normalizado en mayúsculas sin espacios (`AA123BB`). |
| `marca` | `VARCHAR(60)` | `NOT NULL` | — | Fabricante del vehículo. |
| `modelo` | `VARCHAR(60)` | `NOT NULL` | — | Modelo comercial. |
| `anio` | `INTEGER` | `NOT NULL` | `CHECK (anio >= 2005)` | Año de fabricación (regla de antigüedad máxima). |
| `color` | `VARCHAR(30)` | `NOT NULL` | — | Color exterior para identificación del pasajero. |
| `capacidad_pasajeros` | `INTEGER` | `NOT NULL` | `CHECK (capacidad_pasajeros BETWEEN 1 AND 8)` | Plazas habilitadas para pasajeros. |
| `es_activo` | `BOOLEAN` | `NOT NULL` | `TRUE` | Indica el vehículo actualmente seleccionado para operar. |
| `estado_verificacion` | `VARCHAR(20)` | `NOT NULL` | `'pendiente'` | Enum: `'pendiente'`, `'aprobado'`, `'rechazado'`. |

### 3.4 Tabla `documentos_vehiculares` y `polizas_seguro`

* **`documentos_vehiculares`**: Almacena `id (UUID PK)`, `vehiculo_id (FK)`, `tipo_documento` (`'cedula_verde'`, `'vtv_rto'`, `'habilitacion_municipal'`), `url_archivo`, `fecha_vencimiento (DATE)` y `estado_verificacion`.
* **`polizas_seguro`**: Almacena `id (UUID PK)`, `vehiculo_id (FK)`, `aseguradora (VARCHAR)`, `numero_poliza (VARCHAR)`, `tipo_cobertura` (`'responsabilidad_civil'`, `'transporte_pasajeros'`), `fecha_inicio (DATE)`, `fecha_vencimiento (DATE)` y `estado_verificacion`.

### 3.5 Tabla `auditorias_habilitacion`

Tabla de trazabilidad legal e inmutable (sin operaciones `UPDATE` ni `DELETE` desde la capa de aplicación):

| Columna | Tipo PostgreSQL | Nulabilidad | Descripción |
| :--- | :--- | :--- | :--- |
| `id` | `UUID` | `NOT NULL` (`PK`) | Identificador único del evento de auditoría. |
| `conductor_id` | `UUID` | `NOT NULL` (`FK`) | Conductor evaluado. |
| `admin_usuario_id` | `UUID` | `NOT NULL` | UUID (`sub`) del administrador o sistema que ejecutó la acción. |
| `estado_anterior` | `BOOLEAN` | `NOT NULL` | Valor previo de `conductores.habilitado`. |
| `estado_nuevo` | `BOOLEAN` | `NOT NULL` | Valor resultante de `conductores.habilitado`. |
| `motivo` | `TEXT` | `NOT NULL` | Justificación administrativa o detalle de reglas incumplidas. |
| `registrado_en` | `TIMESTAMPTZ` | `NOT NULL` (`now()`) | Marca temporal exacta de la transición. |

### 3.6 Tabla `historial_calificaciones`

| Columna | Tipo PostgreSQL | Nulabilidad | Constraint | Descripción |
| :--- | :--- | :--- | :--- | :--- |
| `id` | `UUID` | `NOT NULL` | `PRIMARY KEY` | Identificador interno del registro. |
| `conductor_id` | `UUID` | `NOT NULL` | `FK -> conductores.id` | Conductor calificado. |
| `viaje_id` | `UUID` | `NOT NULL` | `UNIQUE` | Clave natural de **idempotencia** proveniente de M4/M6. |
| `puntaje` | `INTEGER` | `NOT NULL` | `CHECK (puntaje BETWEEN 1 AND 5)` | Puntuación otorgada por el pasajero. |
| `comentario` | `TEXT` | `NULL` | — | Reseña opcional del viaje. |
| `creado_en` | `TIMESTAMPTZ` | `NOT NULL` | `now()` | Fecha de recepción de la calificación. |

---

## 4. Indexación Espacial, Restricciones e Integridad

### 4.1 Índices Espaciales `GIST` y Búsquedas por Radio (`ST_DWithin`)

Para responder consultas de despacho de M4 (`GET /api/v1/conductores/elegibles?lat=...&lon=...&radio_metros=...`) en milisegundos sin escaneos completos de tabla:

```sql
CREATE INDEX idx_conductores_ubicacion_gist
    ON conductores USING GIST (ubicacion);

CREATE INDEX idx_conductores_elegibles_operativos
    ON conductores (habilitado, estado_operativo)
    WHERE habilitado = TRUE AND estado_operativo = 'disponible';
```

La consulta espacial combina el índice parcial de disponibilidad con el árbol R-Tree (`GIST`) de PostGIS y ordena por distancia geodésica exacta:

```sql
SELECT id, nombre, apellido, calificacion_promedio,
       ST_Distance(ubicacion::geography, ST_SetSRID(ST_MakePoint(:lon, :lat), 4326)::geography) AS distancia_metros
FROM conductores
WHERE habilitado = TRUE
  AND estado_operativo = 'disponible'
  AND ubicacion IS NOT NULL
  AND ST_DWithin(
        ubicacion::geography,
        ST_SetSRID(ST_MakePoint(:lon, :lat), 4326)::geography,
        :radio_metros
      )
ORDER BY distancia_metros ASC
LIMIT :limite;
```

### 4.2 Restricciones de Integridad y Unicidad Parcial

* **Un único vehículo activo por conductor:** Garantizado a nivel de motor mediante un índice único parcial, evitando inconsistencias incluso bajo inserciones concurrentes:
  ```sql
  CREATE UNIQUE INDEX uq_vehiculo_activo_por_conductor
      ON vehiculos (conductor_id)
      WHERE es_activo = TRUE;
  ```
* **Check Constraints de Dominio:** Validación en base de datos de rangos de calificación (`1.00 <= calificacion_promedio <= 5.00`), estados operativos válidos y coherencia cronológica de vigencias (`fecha_vencimiento > fecha_emision`).

### 4.3 Idempotencia en Calificaciones y Lotes

El endpoint `POST /api/v1/conductores/{conductor_id}/calificaciones` (así como el procesamiento en lote desde M6) puede recibir reintentos ante fallos de red. La restricción `UNIQUE(viaje_id)` en `historial_calificaciones` permite ejecutar inserciones idempotentes (`ON CONFLICT (viaje_id) DO NOTHING`), asegurando que un mismo viaje jamás altere dos veces `calificacion_promedio` ni `total_viajes_calificados`.

---

## 5. Gestión de Concurrencia y Transacciones

### 5.1 Bloqueo Pesimista (`SELECT ... FOR UPDATE`)

Las operaciones críticas que modifican el estado de un conductor (habilitación administrativa, transición `disponible` $\leftrightarrow$ `en_viaje` solicitada por M4, o cambio de vehículo activo) adquieren un bloqueo exclusivo a nivel de fila mediante `.with_for_update()` en SQLAlchemy:

* Serializa transacciones concurrentes sobre el mismo `conductor_id` sin bloquear el resto de la tabla.
* Previene anomalías de *Lost Update* y *Write Skew* (por ejemplo, asignar un viaje a un conductor que acaba de ser inhabilitado milisegundos antes).

### 5.2 Patrón Unit of Work (`SQLAlchemy 2.0 Async`)

La capa de aplicación coordina múltiples repositorios (`RepositorioConductores`, `RepositorioVehiculos`, `RepositorioAuditorias`) bajo una única sesión transaccional (`AsyncSession`). Si falla cualquier regla de negocio o restricción de integridad durante la evaluación, se ejecuta `rollback()` automático; solo ante éxito completo se emite `commit()`.

---

## 6. Almacenamiento en Memoria (`Redis 7`)

Redis complementa a PostgreSQL mediante tres estructuras de claves con prefijo de entorno (`m3:`):

| Patrón de Clave | Estructura Redis | TTL | Propósito |
| :--- | :--- | :--- | :--- |
| `m3:geo:conductores:disponibles` | `Sorted Set (GEO)` | Sin TTL global (miembros con timestamp) | Índice geoespacial ultrarrápido actualizado por `PATCH /conductores/{id}/ubicacion` (`GEOADD` / `ZREM`). |
| `m3:ubicacion:meta:{conductor_id}` | `Hash` | `120s` | Metadatos de última telemetría (`lat`, `lon`, `rumbo`, `velocidad`, `ts`). Si expira el TTL, se considera señal perdida. |
| `m3:ratelimit:{ruta}:{hmac_id}` | `Sorted Set (ZSET)` | Ventana dinámica (`60s`) | Control de tasa por ventana deslizante ejecutado atómicamente vía script **Lua**. |

---

## 7. Versionado de Esquema con `Alembic`

Toda evolución del esquema relacional se gestiona mediante migraciones declarativas y reversibles (`upgrade()` / `downgrade()`) ubicadas en `backend/alembic/versions/`:

1. **`001_esquema_inicial_postgis.py`**: Habilitación de extensión `postgis`, creación de tablas base (`conductores`, `licencias_conducir`, `vehiculos`, `documentos_vehiculares`, `polizas_seguro`, `auditorias_habilitacion`) e índices `GIST`.
2. **`002_migracion_uuid_y_constraints.py`**: Estandarización de claves primarias y foráneas a `UUID v4` (contrato `v2.0.0+`) e índices únicos parciales.
3. **`003_calificaciones_e_idempotencia.py`**: Incorporación de `historial_calificaciones`, clave única `viaje_id` y columnas de reputación incremental (`calificacion_promedio`, `total_viajes_calificados`) para el contrato `v3.0.0` / `v3.0.1`.