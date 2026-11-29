# Contrato: operaciones de M3 que se implementan

Resumen de lo que M3 expone. La fuente de verdad es `docs/contract/openapi.yaml` **3.0.1** (PR #126): todo lo de esta tabla está en el contrato y ya está implementado en el código (PRs #128, #129 y #132).

| # | Operación | Roles | PR |
|---|---|---|---|
| 1 | `POST /solicitudes/ofertas/lotes` (`recibirOfertas`) | `servicio` (M5) | 2 |
| 2 | `GET /conductores/{id_conductor}/solicitudes` con `Solicitud` | `conductor` (propio), `operador` | 2 |
| 3 | `POST /conductores/{id_conductor}/calificaciones` (`calificarConductor`) | `servicio` (M2) | 3 |
| 4 | `POST /conductores/{id_conductor}/calificaciones-cliente` (`calificarCliente`) | `conductor` (propio), `operador` | 4 |
| 5 | `PATCH /conductores/{id_conductor}/estado` con `OCUPADO` | `conductor` (propio), `operador` | 1 |
| 6 | `POST /solicitudes/{id_solicitud}` (`responderSolicitud`) | — | 1: se retira del código |

## 1. Recibir ofertas (M5 → M3)

Cuerpo: `{ solicitud_id, tipo_vehiculo, origen_latitud, origen_longitud, destino_latitud, destino_longitud, vence_en, ofertas: [{ oferta_id, conductor_id }] }` (hasta 50). Respuesta `200`: `{ solicitud_id, ofertas_recibidas }`.

| Caso | HTTP | Código |
|---|---|---|
| cuerpo mal formado | 400 | `SOLICITUD_INVALIDA` |
| sin token o inválido | 401 | `NO_AUTENTICADO` |
| rol distinto de `servicio` | 403 | `SIN_PERMISOS` |
| algún conductor no existe | 404 | `NO_ENCONTRADO` |
| `oferta_id` existente con otros datos | 409 | `SOLICITUD_DUPLICADA` |
| duplicados en el lote, más de 50, rangos, tipo o `vence_en` (si no es reenvío) | 422 | `DATOS_INVALIDOS` |
| reenvío idéntico (aunque `vence_en` haya pasado) | 200 | sin crear ofertas |

Lote completo o ninguno. M3 no exige que el conductor esté `DISPONIBLE` ni habilitado.

## 2. Listar solicitudes

`Solicitud`: `oferta_id`, `solicitud_id`, `id_conductor`, `tipo_vehiculo`, `origen_latitud`, `origen_longitud`, `destino_latitud`, `destino_longitud`, `estado` (`PENDIENTE` o `VENCIDA`) y `vence_en`. Filtro `estado`. Un conductor ajeno recibe `403 ACCESO_PROHIBIDO`.

## 3. Calificar al conductor (M2 → M3)

Cuerpo `{ id_viaje, puntaje }`; respuesta `201` con `{ id, id_viaje, id_conductor, puntaje, fecha }`. Errores: `404` (conductor), `409 CALIFICACION_DUPLICADA` (otro puntaje para el mismo viaje), `422 DATOS_INVALIDOS`, `403` para `conductor` y `operador`. Reenvío idéntico: `201` con la existente. No se valida contra una oferta.

## 4. Calificar al cliente

Cuerpo `{ id_viaje, id_cliente, puntaje_cli (1..5), comentario_cli (opcional, hasta 500) }`; respuesta `201` con la calificación. Errores: `404`, `403` (conductor ajeno o `servicio`), `409 CALIFICACION_DUPLICADA` (mismo viaje con otro puntaje o comentario), `422`. M3 solo guarda.

## 5. `PATCH` de estado con `OCUPADO`

| Estado actual | Resultado |
|---|---|
| `DISPONIBLE` | 200, queda `OCUPADO` |
| `OCUPADO` | 200 sin cambios |
| `DESCONECTADO` o `CONECTADO` | 409 `TRANSICION_INVALIDA` |

## 6. Retiro de `responderSolicitud`

La ruta deja de existir en la API (`404`). Se eliminan caso de uso, router, esquemas, errores propios y pruebas. La paridad de rutas deja de tener `RETIRADAS_DEL_CONTRATO` y el `xfail` de `OCUPADO` pasa.

## Matriz de roles (filas que cambian)

| Operación | conductor | operador | servicio |
|---|---|---|---|
| Recibir ofertas | 403 | 403 | permitido |
| Calificar al conductor | 403 | 403 | permitido |
| Calificar al cliente | propio | permitido | 403 |
| Lecturas de M4 (listado, conductor, estado, ubicación) | sin cambios | sin cambios | permitido |
