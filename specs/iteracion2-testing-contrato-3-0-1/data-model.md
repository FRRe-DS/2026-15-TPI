# Modelo de datos: Cierre de la verificación del contrato 3.0.1

Esta funcionalidad **no crea tablas ni migraciones**. Usa el esquema `0004_contrato_3` y el seed existentes. El modelo se documenta para que las pruebas sepan qué verificar y cómo preparar datos aislados.

## Tablas involucradas

### `solicitud` (oferta de M5)

| Columna | Tipo | Regla |
|---|---|---|
| `oferta_id` | UUID, PK | Idempotencia del lote; lo genera M5 |
| `solicitud_id` | UUID | Id de la solicitud en M5 |
| `id_conductor` | UUID, FK | Debe existir; `404` si no |
| `tipo_vehiculo` | texto | `AUTO` o `MOTO` |
| `origen_latitud` / `origen_longitud` | float | Rango `[-90, 90]` / `[-180, 180]` |
| `destino_latitud` / `destino_longitud` | float | Mismo rango |
| `estado` | texto | `PENDIENTE` o `VENCIDA` calculado |
| `vence_en` | timestamptz | Una oferta nueva no puede vencer antes de ahora |
| `fecha_alta` | timestamptz | Orden del listado |

**Restricciones**: `oferta_id` único (PK), enums de estado y tipo, rangos de coordenadas.

**Verificación**: el lote se persiste completo o no se persiste; el reenvío idéntico no altera `vence_en` ni `fecha_alta`.

### `calificacion` (M2 → conductor)

| Columna | Tipo | Regla |
|---|---|---|
| `id` | UUID, PK | Generado por la base |
| `id_conductor` | UUID, FK | Debe existir; `404` si no |
| `id_viaje` | UUID | Único en toda la tabla |
| `puntaje` | entero | `1..5` |
| `fecha` | timestamptz | Generada por la base |

**Restricciones**: `UniqueConstraint("id_viaje")` y `CHECK puntaje BETWEEN 1 AND 5`.

**Efecto en `conductor`**: `suma_puntajes += puntaje`, `cantidad_calificaciones += 1`. `puntaje_promedio` es derivado (`suma / cantidad`), `null` sin calificaciones y con dos decimales.

### `calificacion_cliente` (conductor → cliente)

| Columna | Tipo | Regla |
|---|---|---|
| `id` | UUID, PK | Generado por la base |
| `id_conductor` | UUID, FK | Dueño de la calificación |
| `id_viaje` | UUID | Junto con el conductor forma la clave |
| `id_cliente` | UUID | Id del cliente en M5/M6 |
| `puntaje_cli` | entero | `1..5` |
| `comentario_cli` | texto o `null` | Hasta 500 caracteres |
| `fecha` | timestamptz | Generada por la base |

**Restricciones**: `UniqueConstraint("id_conductor", "id_viaje")`, `CHECK puntaje_cli` y longitud del comentario.

**Efecto en el conductor**: ninguno; no actualiza el promedio.

### `conductor` (campos usados por las pruebas)

| Campo | Uso |
|---|---|
| `id_conductor` | UUID; claim `id_conductor` del token |
| `estado` | `DESCONECTADO`, `CONECTADO`, `DISPONIBLE`, `OCUPADO` |
| `id_vehiculo_activo` | No cambia al pedir `OCUPADO` |
| `fecha_ultimo_cambio_estado` | No cambia en un `OCUPADO` idempotente |
| `latitud`, `longitud`, `fecha_act_ubic` | No cambian al pedir `OCUPADO` |
| `suma_puntajes`, `cantidad_calificaciones` | Totales de calificaciones recibidas |

## Datos del seed

`infra/seed/cargar_datos.py` ya provee:

- Conductores con y sin calificaciones; el conductor `30111222` (UUID `a1f3c5d7-…-0001`) es el usuario `conductor.m3` del E2E.
- Ofertas `1001`–`1005` con estados vigentes y vencidos.
- Calificaciones y calificaciones al cliente con IDs deterministas (`id_calificacion_seed`, `id_calificacion_cliente_seed`).

**Regla**: las pruebas leen esas constantes o generan UUID propios; no hardcodean UUID sueltos ni asumen cantidades que el seed pueda cambiar.

## Datos por prueba

- **Contrato**: no usa base; lee el YAML y valida respuestas con dobles.
- **Integración**: cada prueba crea sus ofertas y calificaciones con UUID únicos y limpia lo suyo; no trunca tablas compartidas.
- **Concurrencia**: mismo criterio, con dos clientes HTTP y una barrera; las claves se eligen para no chocar con otras pruebas.
- **E2E**: usa el seed del Compose y datos con DNI/patente/UUID exclusivos por ejecución cuando crea recursos.

## Invariantes que las pruebas deben cuidar

1. Una oferta pertenece a un conductor existente.
2. `oferta_id` es único; un reenvío idéntico no duplica.
3. `id_viaje` es único en `calificacion`; los totales se actualizan una sola vez.
4. `(id_conductor, id_viaje)` es único en `calificacion_cliente`.
5. `OCUPADO` solo se alcanza desde `DISPONIBLE`; desde `OCUPADO` es idempotente.
6. `puntaje` y `puntaje_cli` están entre 1 y 5; el comentario no supera 500 caracteres.
7. La ubicación ausente se representa con tres `null`, nunca `(0, 0)`.
