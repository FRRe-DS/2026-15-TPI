# Contrato: operaciones de M3 nuevas o ajustadas

Resumen de lo que M3 expone. La fuente de verdad es `docs/contract/openapi.yaml`: las operaciones 1 a 3 ya están en la versión 2.0.0; las demás entran en la **2.1.0** (PR 1).

| # | Operación | Roles | Estado en el contrato | PR |
|---|---|---|---|---|
| 1 | `POST /conductores/{id_conductor}/solicitudes` (`crearSolicitudConductor`) | `servicio` | 2.0.0 | 2 |
| 2 | `GET /conductores/{id_conductor}/solicitudes` con campos nuevos | `conductor`, `operador` | 2.0.0 (campos ya definidos) | 2 |
| 3 | `POST /solicitudes/{id_solicitud}` (`responderSolicitud`) | — | **se retira** en 2.1.0: aceptar o rechazar es de M5 | 1 |
| 4 | `POST /conductores/{id_conductor}/calificaciones` (`calificarConductor`) | `servicio` | 2.0.0 | 3 |
| 5 | `POST /conductores/{id_conductor}/viaje/llegada` | `conductor`, `operador` | **propuesta** 2.1.0 | 4 |
| 6 | `POST /conductores/{id_conductor}/viaje/finalizacion` | `conductor`, `operador` | **propuesta** 2.1.0 | 4 |
| 7 | `POST /conductores/{id_conductor}/viaje/cancelacion` | `conductor`, `operador` | **propuesta** 2.1.0 | 4 |
| 8 | `POST /conductores/{id_conductor}/viaje/calificacion-cliente` | `conductor`, `operador` | **propuesta** 2.1.0 | 4 |

Las rutas 5 a 8 son una propuesta de Backend: se confirman con Frontend (que las usa) y con M6 antes de escribirlas en el contrato.

## 1. Crear oferta (M5 → M3)

Cuerpo, respuestas y ejemplos: ver el contrato 2.0.0. Resumen de errores:

| Caso | HTTP | Código |
|---|---|---|
| id de path no UUID o cuerpo mal formado | 400 | `SOLICITUD_INVALIDA` |
| sin token o inválido | 401 | `NO_AUTENTICADO` |
| rol distinto de `servicio` | 403 | `SIN_PERMISOS` |
| conductor inexistente | 404 | `NO_ENCONTRADO` |
| mismo `id_solicitud_m5` o (conductor, `id_viaje`) con datos distintos | 409 | `SOLICITUD_DUPLICADA` |
| conductor no habilitado o no `DISPONIBLE` | 422 | `CONDUCTOR_NO_HABILITADO` |
| datos inválidos (rango, tipo, `vence_en` pasado) | 422 | `DATOS_INVALIDOS` |
| reenvío idéntico | 201 | la oferta existente |

## 3. Retiro de `responderSolicitud`

La PR 1 elimina del contrato la operación `POST /solicitudes/{id_solicitud}`, sus respuestas `410`, `409 SOLICITUD_YA_RESPONDIDA`, `502 M5_NO_DISPONIBLE` y los textos que solo ella usaba. La descripción del contrato aclara que el conductor acepta o rechaza en M5. La ruta deja de existir en la API (`404`).

## 4. Calificar al conductor (M6 → M3)

Cuerpo `{ id_viaje, puntaje }`; respuesta `201` con `{ id, id_viaje, id_conductor, puntaje, fecha }`. Errores: `404 NO_ENCONTRADO` (sin oferta `ACEPTADO` de ese conductor y viaje), `409 CALIFICACION_DUPLICADA`, `422 DATOS_INVALIDOS` (puntaje fuera de 1..5 o no entero, `id_viaje` ausente), `403` para `conductor` y `operador`.

## 5 a 8. Acciones del viaje (propuesta)

Sin cuerpo, salvo `calificacion-cliente`, que lleva `{ puntaje }` (entero de 1 a 5). El viaje es la oferta `ACEPTADO` más reciente del conductor mientras esté `OCUPADO` (decisión 7 de [research.md](../research.md)).

| Operación | Respuesta con `200` de M6 | Efecto en M3 |
|---|---|---|
| `llegada` | 200 con el estado del conductor | ninguno |
| `finalizacion` | 200 con el estado del conductor | `OCUPADO` → `DISPONIBLE` |
| `cancelacion` | 200 con el estado del conductor | `OCUPADO` → `DISPONIBLE` |
| `calificacion-cliente` | 200 con el estado del conductor | ninguno; no se guarda el puntaje |

| Caso | HTTP | Código |
|---|---|---|
| sin viaje aceptado (conductor no `OCUPADO` o sin oferta `ACEPTADO`) | 409 | `TRANSICION_INVALIDA` |
| conductor distinto del dueño | 403 | `ACCESO_PROHIBIDO` |
| `servicio` | 403 | `SIN_PERMISOS` |
| M6 no responde o falla | 502 | `M6_NO_DISPONIBLE` |
| puntaje inválido | 422 | `DATOS_INVALIDOS` |

## Matriz de roles (filas que cambian)

| Operación | conductor | operador | servicio |
|---|---|---|---|
| Crear oferta | 403 | 403 | permitido |
| Calificar al conductor | 403 | 403 | permitido |
| Acciones del viaje | propias | permitido | 403 |
| Lecturas de M4 (listado, conductor, estado, ubicación) | sin cambios | sin cambios | permitido |
