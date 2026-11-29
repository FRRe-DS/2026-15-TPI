# Modelo de Datos: Iteración 2 — Backend

Interfaz entre **Backend** y **Datos y seguridad**: lo que el backend necesita de la base `m3` (PostgreSQL) para los endpoints de la Iteración 2. Extiende el [modelo de la Iteración 1](../iteracion1/data-model.md). **Backend no escribe la migración ni el seed**: los hace Datos y seguridad (issue #36) y este documento es lo que acordamos.

Los nombres son una **propuesta**. Cualquier cambio se avisa y se actualiza acá antes de implementarlo. Todas las fechas y horas en UTC. Los modelos SQLAlchemy (`backend/app/infraestructura/db/modelos.py`) los mantiene Datos y seguridad. Desde el contrato 3.0.0, todas las claves primarias y foráneas son UUID (`gen_random_uuid()` por defecto); los IDs históricos se migran con `id_uuid_legacy` y el seed usa la misma función.

## Cambios en tablas existentes

### conductor (columna reemplazada y columnas nuevas)

| Campo | Tipo | Reglas |
|---|---|---|
| `estado` | texto | **Reemplaza a `conectado` y `disponible`.** `DESCONECTADO` (por defecto), `CONECTADO`, `DISPONIBLE` u `OCUPADO`, con `CHECK`. Obligatorio |
| `id_vehiculo_activo` | UUID, FK → `vehiculo.id_vehiculo`, nulo | Vehículo con el que trabaja. Debe ser de ese conductor (lo valida el backend). `ON DELETE SET NULL` |
| `fecha_ultimo_cambio_estado` | timestamptz, nulo | Es el campo `actualizado` del contrato. Cambia con el estado o el vehículo activo. **No** cambia por la ubicación. Nulo hasta el primer cambio |
| `suma_puntajes` | entero | Por defecto 0. No negativo |
| `cantidad_calificaciones` | entero | Por defecto 0. No negativo |

- **Migración de `conectado` y `disponible` a `estado`**: `conectado = false` → `DESCONECTADO`; `conectado = true` y `disponible = true` → `DISPONIBLE`; `conectado = true` y `disponible = false` → `CONECTADO`. Después se eliminan las dos columnas y el índice `ix_conductor_disponible`, y se crea un índice por `estado`. El valor `OCUPADO` lo informa la app del conductor con `PATCH /estado` después de aceptar una oferta en M5.
- `puntaje_promedio` **no se guarda**: se calcula como `suma_puntajes / cantidad_calificaciones` (nulo si la cantidad es 0). Las tablas `calificacion` y `calificacion_cliente` registran los viajes ya calificados; M2 y la app del conductor escriben las calificaciones, y los totales agregados del conductor se actualizan con cada alta.
- `latitud`, `longitud` y `fecha_act_ubic` ya existen desde la Iteración 1 y se empiezan a usar.
- `CHECK`: `cantidad_calificaciones >= 0` y `suma_puntajes >= 0`; si la cantidad es 0, la suma es 0.
- Índice sugerido por `id_vehiculo_activo`.

### vehiculo_tipo_servicio

Sin cambios de esquema. `habilitado` pasa a mantenerse sincronizado con la habilitación del vehículo (aprobar → verdadero; suspender o rechazar → falso). Lo hace el backend, en la misma transacción que la acción de habilitación.

## Tablas nuevas

### solicitud (oferta de M5)

| Campo | Tipo | Reglas |
|---|---|---|
| `oferta_id` | UUID, PK | Identificador de la oferta en M5; clave de idempotencia del lote |
| `solicitud_id` | UUID | Identificador de la solicitud en M5, compartido por todas las ofertas del lote |
| `id_conductor` | UUID, FK → `conductor` | Obligatorio. `ON DELETE RESTRICT` |
| `tipo_vehiculo` | texto | `AUTO` o `MOTO`, con `CHECK` |
| `origen_latitud`, `origen_longitud` | double precision | Obligatorias, dentro de [-90, 90] y [-180, 180] |
| `destino_latitud`, `destino_longitud` | double precision | Obligatorias, dentro de [-90, 90] y [-180, 180] |
| `estado` | texto | `PENDIENTE` o `VENCIDA`, con `CHECK` |
| `vence_en` | timestamptz | Obligatorio; M5 envía el mismo valor para todo el lote |
| `fecha_alta` | timestamptz | Autogenerada por la base |

- M3 guarda cada oferta como `PENDIENTE`; no registra `respuesta` ni `hora_rta`: la aceptación y el rechazo los hace M5 fuera de M3.
- Índice por `(id_conductor, estado)`.
- `POST /solicitudes` recibe `LoteOfertas` de M5 (`solicitud_id`, datos del viaje, `ofertas` con `oferta_id` y `conductor_id`, y `vence_en`) y responde `200 ResultadoLoteOfertas`. Es idempotente por `oferta_id`: un reenvío idéntico no inserta filas; el mismo `oferta_id` con otros datos responde `409 SOLICITUD_DUPLICADA`. Un lote nuevo con `vence_en` pasado responde `422 DATOS_INVALIDOS`.
- El estado `VENCIDA` se calcula al leer cuando pasó `vence_en`; ver [research.md](./research.md), decisión 7.

### calificacion

| Campo | Tipo | Reglas |
|---|---|---|
| `id` | UUID, PK | `gen_random_uuid()` por defecto |
| `id_conductor` | UUID, FK → `conductor` | Obligatorio. `ON DELETE CASCADE` |
| `id_viaje` | UUID | Obligatorio y único; UUID del viaje en M6 |
| `puntaje` | entero | Entre 1 y 5, con `CHECK` |
| `fecha` | timestamptz | Autogenerada por la base |

- M2 la escribe con `POST /conductores/{id_conductor}/calificaciones`. Un reenvío idéntico devuelve la existente; cambiar el puntaje responde `409 CALIFICACION_DUPLICADA`.

### calificacion_cliente

| Campo | Tipo | Reglas |
|---|---|---|
| `id_calificacion_cliente` | UUID, PK | `gen_random_uuid()` por defecto |
| `id_conductor` | UUID, FK → `conductor` | Obligatorio. `ON DELETE CASCADE` |
| `id_viaje` | UUID | Obligatorio; único junto con `id_conductor` |
| `id_cliente` | UUID | Obligatorio; `clientId` de M2/M6 |
| `puntaje_cli` | entero | Entre 1 y 5, con `CHECK` |
| `comentario_cli` | texto, nulo | Opcional, hasta 500 caracteres, con `CHECK` |
| `fecha` | timestamptz | Autogenerada por la base |

- La escribe la app del conductor con `POST /conductores/{id_conductor}/calificaciones-cliente`. La unicidad por `(id_conductor, id_viaje)` hace idempotente el reenvío.

### vehiculo_documento

| Campo | Tipo | Reglas |
|---|---|---|
| `id_documento` | UUID, PK | Autogenerado |
| `id_vehiculo` | UUID, FK → `vehiculo` | Obligatorio. `ON DELETE RESTRICT` |
| `tipo` | texto | `SEGURO`, `CEDULA_VERDE` o `VTV`, con `CHECK` |
| `numero` | texto | Obligatorio |
| `entidad_emisora` | texto, nulo | Opcional |
| `fecha_emision` | fecha | Obligatoria |
| `fecha_vencimiento` | fecha | Obligatoria. `CHECK` posterior a `fecha_emision` |
| `url_archivo` | texto | Obligatorio, URI válida |
| `fecha_registro` | timestamptz | Autogenerada por la base |

El estado `VIGENTE` o `VENCIDO` **no se guarda**: se calcula al leer con la fecha actual, igual que en el documento del conductor. Los documentos son de solo escritura: nunca se actualizan ni se borran.

### viaje_finalizado *(retirada)*

Se retiró con el contrato 3.0.0, que sacó `POST /integraciones/m6/.../finalizacion`. **Datos y seguridad no crea esta tabla.**

## Relaciones

- Un conductor tiene cero o un vehículo activo, cero o más ofertas (`solicitud`), cero o más calificaciones recibidas y cero o más calificaciones de clientes.
- Un vehículo tiene cero o más documentos.
- Una oferta pertenece a un conductor; el `solicitud_id` la agrupa con las demás ofertas del lote de M5.

## Transiciones

### Oferta (`solicitud`)

| Estado guardado | Situación | Estado expuesto |
|---|---|---|
| `PENDIENTE` | `ahora <= vence_en` | `PENDIENTE` |
| `PENDIENTE` | `ahora > vence_en` | `VENCIDA` (calculada) |

M3 no acepta ni rechaza ofertas: esa decisión vive en M5. `ahora` es la hora del servidor.

### Estado del conductor

Las reglas y sus resultados están en [research.md](./research.md), decisión 5. En resumen: para quedar `DISPONIBLE` el conductor debe estar `APROBADA` y tener un vehículo activo `APROBADA`; si pierde el vehículo activo estando `DISPONIBLE`, pasa a `CONECTADO`. `OCUPADO` lo informa la app del conductor con `PATCH /estado` después de aceptar una oferta en M5.

| Estado actual | Pide | Resultado |
|---|---|---|
| cualquiera | `DESCONECTADO` o `CONECTADO` | ese estado |
| `DESCONECTADO`, `CONECTADO` u `OCUPADO` | `DISPONIBLE` (cumple la regla) | `DISPONIBLE` |
| cualquiera | `DISPONIBLE` (no cumple la regla) | no cambia; `422` |
| `DISPONIBLE` | `OCUPADO` (aceptó una oferta en M5) | `OCUPADO` |
| otro estado | `OCUPADO` | no cambia; `422` |

## Bloqueos que usa el backend

| Operación | Bloquea |
|---|---|
| Estado del conductor | Fila del `conductor` (`SELECT ... FOR UPDATE`) |
| Recepción de ofertas de M5 | Inserción idempotente por `oferta_id` en `solicitud` |
| Alta de calificación | Fila del `conductor` para actualizar `suma_puntajes` y `cantidad_calificaciones` |
| Acción de habilitación del vehículo (ya existente) | Fila del `vehiculo` |

Datos y seguridad no tiene que crear nada para esto; se pide solo que las FK estén definidas.

## Datos de prueba mínimos (seed, a cargo de Datos y seguridad)

- Conductores con ubicación distinta y uno **sin ubicación** (los tres campos en nulo).
- Conductores en cada uno de los cuatro `estado` y uno con `id_vehiculo_activo` en nulo.
- Un conductor con calificaciones recibidas y hechas a clientes (promedio no nulo) y otro sin ninguna; los totales se recalculan al insertar cada calificación.
- Vehículos con tipos de servicio habilitados.
- Ofertas `PENDIENTE` con `vence_en` vigente y vencido (el estado `VENCIDA` se calcula al leer).
- Documentos de vehículo, uno `VIGENTE` y uno `VENCIDO`.
- Un usuario conductor cuyo `id_conductor` del token coincida con un conductor del seed. Los UUIDs del seed se derivan con `id_uuid_legacy`, igual que la migración 3.0.0.

## Notas para la implementación

- El listado de conductores y el detalle deben traer las columnas nuevas sin consultas adicionales por fila (el listado carga vehículos, documentos y tipos de servicio en consultas agrupadas, como en la Iteración 1).
- `GET /conductores/{id}/vehiculos/{id_vehiculo}` ahora devuelve `documentos` del vehículo en lugar de la lista vacía.
- El filtro `tipo_servicio` del listado usa `vehiculo_tipo_servicio` (conductores con al menos un vehículo con ese tipo habilitado).
