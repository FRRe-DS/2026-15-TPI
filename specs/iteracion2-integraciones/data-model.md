# Modelo de datos (Fase 1): Integraciones de M3 con M4, M5 y M6

Este documento es la **interfaz con el grupo de Datos y seguridad** ([#123](https://github.com/FRRe-DS/2026-15-TPI/issues/123)): qué necesita el backend de la base. La migración (reversible, siguiente a `0003_ids_uuid`), el modelo ORM de `modelos.py` y el seed son de ese grupo. Los ids son UUID v4 generados por la base con `gen_random_uuid()`.

## Solicitud (oferta de viaje) — cambia

Tabla `solicitud`. Hoy tiene `id_solicitud`, `id_conductor`, `id_viaje` (nulo permitido), `estado`, `vence_en`, `respuesta` y `hora_rta`.

| Campo | Tipo | Regla |
|---|---|---|
| `id_solicitud` | uuid, PK | sin cambios |
| `id_conductor` | uuid, FK a `conductor` | sin cambios |
| `id_viaje` | uuid, **NOT NULL** | cambia: hoy es opcional |
| `id_solicitud_m5` | uuid, NOT NULL | nuevo: id de la oferta en M5 |
| `tipo_servicio` | texto, NOT NULL | nuevo: mismos valores que `TipoServicio` del vehículo (CHECK) |
| `origen_latitud`, `origen_longitud` | doble precisión, NOT NULL | nuevos; CHECK −90..90 y −180..180 |
| `origen_direccion` | texto, hasta 300, nulo permitido | nuevo |
| `destino_latitud`, `destino_longitud` | doble precisión, NOT NULL | nuevos; mismos CHECK |
| `destino_direccion` | texto, hasta 300, nulo permitido | nuevo |
| `estado`, `vence_en`, `respuesta`, `hora_rta` | sin cambios | se mantienen los CHECK existentes |

**Restricciones únicas**
- `id_solicitud_m5` único en toda la tabla.
- (`id_conductor`, `id_viaje`) único.

**Índice** nuevo (`id_conductor`, `estado`, `hora_rta`) o equivalente, para buscar la oferta `ACEPTADO` más reciente de un conductor (decisión 7 de [research.md](./research.md)).

**Reglas de dominio** (no son de la base): `vence_en` posterior a la hora del servidor al crearla; origen y destino válidos. Transiciones: `PENDIENTE` → `ACEPTADO` o `RECHAZADO`; `VENCIDA` se calcula, no se guarda.

**Datos existentes**: no hay que preservarlos (solo datos de prueba). La migración puede vaciar `solicitud` o rellenar los campos nuevos con valores fijos de seed; lo decide Datos y seguridad.

## Calificación — nueva

Tabla `calificacion`: una fila por viaje calificado.

| Campo | Tipo | Regla |
|---|---|---|
| `id_calificacion` | uuid, PK | `gen_random_uuid()` |
| `id_conductor` | uuid, FK a `conductor` | NOT NULL |
| `id_viaje` | uuid, NOT NULL | **único**: un viaje se califica una sola vez |
| `puntaje` | entero, NOT NULL | CHECK 1..5 |
| `fecha` | timestamptz, NOT NULL | la fija el servidor al registrar |

Sin columna de comentario (fuera de alcance). El `id_viaje` es de M6: **no** lleva FK a otra tabla; el vínculo con la oferta se valida en el caso de uso.

## Conductor — sin cambios de esquema

`suma_puntajes` y `cantidad_calificaciones` ya existen y se actualizan con cada calificación. `estado` ya admite `OCUPADO` y `DISPONIBLE`.

## Entidades del dominio (Backend)

- **`Solicitud`** (`dominio/solicitud.py`): suma `id_solicitud_m5`, `tipo_servicio`, `origen`, `destino` (`PuntoViaje`: latitud, longitud, dirección opcional) y hace `id_viaje` obligatorio. Método de fábrica `crear(...)` que valida rango y vigencia. Comparación `mismos_datos(otra)` para el reenvío idéntico.
- **`Calificacion`** (`dominio/calificacion.py`): `id`, `id_conductor`, `id_viaje`, `puntaje` (1..5), `fecha`. `crear(...)` valida el puntaje entero.
- **`Conductor.registrar_calificacion(puntaje)`**: valida el rango, suma el puntaje y la cantidad.
- **`disponibilidad.liberar_conductor(conductor, ahora)`**: `OCUPADO` → `DISPONIBLE`; si no estaba `OCUPADO`, `ConductorNoHabilitado`/error de transición.

## Puertos de repositorio que cambian

- `RepositorioSolicitudes`: `guardar` (con los campos nuevos), `obtener_por_id_solicitud_m5(id)`, `obtener_por_conductor_y_viaje(id_conductor, id_viaje)`, `obtener_aceptada_mas_reciente(id_conductor)`. `listar_por_conductor` no cambia.
- `RepositorioCalificaciones` (nuevo): `guardar`, `obtener_por_viaje(id_viaje)`.
- `UnidadDeTrabajo`: suma `calificaciones`.

## Seed

Ofertas de ejemplo con los campos nuevos (una `PENDIENTE` vigente, una `ACEPTADO`, una vencida) y, si hace falta para las pruebas de punta a punta, una calificación. Los ids siguen siendo fijos en el seed.
