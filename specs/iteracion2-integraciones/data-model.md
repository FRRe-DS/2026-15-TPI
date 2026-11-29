# Modelo de datos (Fase 1): Integraciones de M3 con M2, M4, M5 y M6

Este documento es la **interfaz con el grupo de Datos y seguridad** ([#125](https://github.com/FRRe-DS/2026-15-TPI/issues/125) y [#123](https://github.com/FRRe-DS/2026-15-TPI/issues/123)): qué necesita el backend de la base. La migración (reversible, siguiente a `0003_ids_uuid`), el modelo ORM de `modelos.py` y el seed son de ese grupo. Los ids son UUID v4 generados por la base con `gen_random_uuid()`.

## Solicitud (oferta de M5) — cambia

Tabla `solicitud`. Una fila por oferta; el lote de M5 se descompone en una oferta por conductor.

| Campo | Tipo | Regla |
|---|---|---|
| `oferta_id` | uuid, **único** | id de la oferta en M5; clave de idempotencia. Puede ser la PK |
| `solicitud_id` | uuid, NOT NULL | solicitud de M5 |
| `id_conductor` | uuid, FK a `conductor` | NOT NULL |
| `tipo_vehiculo` | texto, NOT NULL | CHECK `AUTO` o `MOTO` |
| `origen_latitud`, `origen_longitud` | doble precisión, NOT NULL | CHECK −90..90 y −180..180 |
| `destino_latitud`, `destino_longitud` | doble precisión, NOT NULL | mismos CHECK |
| `estado` | texto, NOT NULL | `PENDIENTE`; `VENCIDA` se calcula y no se guarda |
| `vence_en` | timestamptz, NOT NULL | |

- **Se quitan** `id_viaje`, `respuesta` y `hora_rta`, y la unicidad por (`id_conductor`, `id_viaje`): aceptar o rechazar es de M5 y M3 no conoce el viaje.
- **Índice** por `id_conductor` para el listado.
- **Datos existentes**: no hay que preservarlos. Las filas con `ACEPTADO` o `RECHAZADO` se descartan o se llevan a `PENDIENTE`; lo decide Datos y seguridad.

## Calificación del conductor — nueva o ajustada

Tabla `calificacion`: una fila por viaje calificado por M2.

| Campo | Tipo | Regla |
|---|---|---|
| `id_calificacion` | uuid, PK | `gen_random_uuid()` |
| `id_conductor` | uuid, FK a `conductor` | NOT NULL |
| `id_viaje` | uuid, NOT NULL | **único**; es el viaje de M6, sin FK |
| `puntaje` | smallint, NOT NULL | CHECK 1..5 |
| `fecha` | timestamptz, NOT NULL | la fija el servidor |

Sin comentario. No se valida contra ninguna oferta.

## Calificación del cliente — nueva

Tabla `calificacion_cliente`.

| Campo | Tipo | Regla |
|---|---|---|
| `id_calificacion_cliente` | uuid, PK | `gen_random_uuid()` |
| `id_conductor` | uuid, FK a `conductor` | NOT NULL |
| `id_viaje` | uuid, NOT NULL | viaje de M6, sin FK |
| `id_cliente` | uuid, NOT NULL | cliente de M2, sin FK |
| `puntaje_cli` | smallint, NOT NULL | CHECK 1..5 |
| `comentario_cli` | texto, nulo permitido | hasta 500 caracteres |
| `fecha` | timestamptz, NOT NULL | la fija el servidor |

**Única** por (`id_conductor`, `id_viaje`).

## Conductor — sin cambios de esquema

`suma_puntajes` y `cantidad_calificaciones` ya existen. `estado` ya admite `OCUPADO`.

## Entidades del dominio (Backend)

- **`Solicitud`** (`dominio/solicitud.py`): `oferta_id`, `solicitud_id`, `id_conductor`, `tipo_vehiculo`, origen y destino (latitud y longitud), `vence_en`, `estado`. Fábrica `crear(...)` que valida rangos y vigencia; `estado_efectivo(ahora)` calcula `VENCIDA`; `mismos_datos(otra)` para el reenvío idéntico. Se elimina `responder`.
- **`Calificacion`** (`dominio/calificacion.py`): `id`, `id_conductor`, `id_viaje`, `puntaje`, `fecha`; valida el puntaje entero.
- **`CalificacionCliente`**: `id`, `id_conductor`, `id_viaje`, `id_cliente`, `puntaje_cli`, `comentario_cli`, `fecha`; valida puntaje y largo del comentario.
- **`Conductor.registrar_calificacion(puntaje)`**: valida el rango, suma el puntaje y la cantidad.
- **`disponibilidad`**: suma la transición `DISPONIBLE → OCUPADO` (y `OCUPADO → OCUPADO` sin cambios).

## Puertos de repositorio que cambian

- `RepositorioSolicitudes`: `guardar_lote(ofertas)` (atómico), `listar_por_oferta_ids(ids)`, `listar_por_conductor(id)`. Se elimina `obtener` por id propio si ya nadie lo usa.
- `RepositorioCalificaciones` (nuevo): `guardar`, `obtener_por_viaje(id_viaje)`.
- `RepositorioCalificacionesCliente` (nuevo): `guardar`, `obtener_por_conductor_y_viaje(id_conductor, id_viaje)`.
- `UnidadDeTrabajo`: suma `calificaciones` y `calificaciones_cliente`.

## Seed

Ofertas de ejemplo con los campos nuevos (una `PENDIENTE` vigente y una vencida) y, si hace falta para las pruebas de punta a punta, una calificación de cada tipo. Los ids siguen siendo fijos en el seed.
