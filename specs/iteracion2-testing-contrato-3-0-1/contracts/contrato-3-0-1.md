# Contrato verificado: API M3 3.0.1

Documento de trabajo para las pruebas de contrato. La fuente normativa es `docs/contract/openapi.yaml` versión `3.0.1`; este archivo resume lo que la suite debe verificar.

## Las 19 operaciones

| # | Método y ruta | `operationId` | Roles | Éxito |
|---|---|---|---|---|
| 1 | `POST /conductores` | `crearConductor` | operador, conductor | `201` |
| 2 | `GET /conductores` | `listarConductores` | operador, servicio | `200` |
| 3 | `GET /conductores/{id_conductor}` | `obtenerConductor` | operador, conductor propio, servicio | `200` |
| 4 | `GET /conductores/{id_conductor}/habilitacion` | `obtenerHabilitacionConductor` | operador, conductor propio, servicio | `200` |
| 5 | `POST /conductores/{id_conductor}/habilitacion` | `accionHabilitacionConductor` | operador (con `id_operador`) | `200` |
| 6 | `POST /conductores/{id_conductor}/documentacion` | `crearDocumentacionConductor` | operador, conductor propio | `201` |
| 7 | `POST /conductores/{id_conductor}/vehiculos` | `crearVehiculo` | operador, conductor propio | `201` |
| 8 | `GET /conductores/{id_conductor}/vehiculos` | `listarVehiculos` | operador, conductor propio, servicio | `200` |
| 9 | `GET /conductores/{id_conductor}/vehiculos/{id_vehiculo}` | `obtenerVehiculo` | operador, conductor propio, servicio | `200` |
| 10 | `POST /conductores/{id_conductor}/vehiculos/{id_vehiculo}/habilitacion` | `accionHabilitacionVehiculo` | operador (con `id_operador`) | `200` |
| 11 | `GET /conductores/{id_conductor}/vehiculos/{id_vehiculo}/tipos-servicio` | `listarTiposServicioVehiculo` | operador, conductor propio, servicio | `200` |
| 12 | `POST /conductores/{id_conductor}/vehiculos/{id_vehiculo}/documentacion` | `crearDocumentacionVehiculo` | operador, conductor propio | `201` |
| 13 | `GET /conductores/{id_conductor}/estado` | `obtenerEstadoConductor` | operador, conductor propio, servicio | `200` |
| 14 | `PATCH /conductores/{id_conductor}/estado` | `actualizarEstadoConductor` | operador, conductor propio | `200` |
| 15 | `GET /conductores/{id_conductor}/ubicacion` | `obtenerUbicacionConductor` | operador, conductor propio, servicio | `200` |
| 16 | `GET /conductores/{id_conductor}/solicitudes` | `listarSolicitudesConductor` | operador, conductor propio | `200` |
| 17 | `POST /solicitudes/ofertas/lotes` | `recibirOfertas` | servicio (M5) | `200` |
| 18 | `POST /conductores/{id_conductor}/calificaciones` | `calificarConductor` | servicio (M2) | `201` |
| 19 | `POST /conductores/{id_conductor}/calificaciones-cliente` | `calificarCliente` | operador, conductor propio | `201` |

**Regla del test**: el conjunto `set(paths × métodos)` del YAML debe ser exactamente este. Cualquier operación de más o de menos hace fallar la suite.

## Rutas retiradas que deben dar `404`

| Ruta retirada | Reemplazo / motivo |
|---|---|
| `POST /solicitudes` | Movida a `POST /solicitudes/ofertas/lotes` en 3.0.1 |
| `POST /solicitudes/{id_solicitud}` | M5 hace la aceptación; M3 ya no responde ofertas |
| `PATCH /integraciones/m4/conductores/{id}/disponibilidad` | M3 no expone escrituras para M4 |
| `POST /integraciones/m6/viajes/{id}/finalizacion` | M3 no expone escrituras para M6 |
| `GET /viajes/{id_viaje}`, `POST /viajes/{id_viaje}/cancelar`, `POST /viajes/{id_viaje}/finalizar`, `POST /viajes/{id_viaje}/calificacion-cliente` | Retiradas del contrato antes de 3.0.0 |

## Catálogo de errores

| HTTP | Códigos vigentes |
|---|---|
| `400` | `SOLICITUD_INVALIDA` |
| `401` | `NO_AUTENTICADO` |
| `403` | `SIN_PERMISOS`, `ACCESO_PROHIBIDO` |
| `404` | `NO_ENCONTRADO` |
| `409` | `DNI_DUPLICADO`, `PATENTE_DUPLICADA`, `TRANSICION_INVALIDA`, `SOLICITUD_DUPLICADA`, `CALIFICACION_DUPLICADA` |
| `422` | `DATOS_INVALIDOS`, `LICENCIA_VIGENTE_REQUERIDA`, `CONDUCTOR_NO_HABILITADO` |
| `429` | `LIMITE_DE_SOLICITUDES` |
| `503` | `SERVICIO_TEMPORALMENTE_NO_DISPONIBLE` |

**Regla del test**: todo `codigo` usado en un ejemplo del YAML debe pertenecer al conjunto de su estado HTTP. `ACCESO_PROHIBIDO` debe estar declarado además de `SIN_PERMISOS`.

## Reglas por operación nueva

### `POST /solicitudes/ofertas/lotes`

- Cuerpo con 1 a 50 ofertas; cada una con `oferta_id`, `solicitud_id`, `id_conductor`, tipo de vehículo, origen, destino y `vence_en`.
- `200` con `ofertas_recibidas`; todas quedan `PENDIENTE`.
- Reenvío idéntico: `200` sin duplicar y conserva el vencimiento original.
- Mismo `oferta_id` con otros datos: `409 SOLICITUD_DUPLICADA`.
- Lote nuevo con `vence_en` pasado: `422 DATOS_INVALIDOS`.
- Conductor inexistente: `404`; no se persiste ninguna oferta del lote.
- Solo rol `servicio`; conductor u operador reciben `403 SIN_PERMISOS`.
- M3 no registra aceptación ni rechazo.

### `POST /conductores/{id_conductor}/calificaciones`

- Cuerpo `{ id_viaje, puntaje }`.
- `201` con la calificación; actualiza `suma_puntajes` y `cantidad_calificaciones`.
- Reenvío idéntico: `201` con la calificación existente.
- Mismo `id_viaje` con otro `puntaje`: `409 CALIFICACION_DUPLICADA` sin tocar totales.
- `puntaje` fuera de 1–5: `422 DATOS_INVALIDOS`.
- Conductor inexistente: `404`.
- Solo rol `servicio`; conductor u operador reciben `403`.

### `POST /conductores/{id_conductor}/calificaciones-cliente`

- Cuerpo `{ id_viaje, id_cliente, puntaje_cli, comentario_cli? }`.
- `201`; no modifica el promedio del conductor.
- Única por `(id_conductor, id_viaje)`; reenvío idéntico `201`, distinto puntaje o comentario `409`.
- Conductor propio u operador; conductor ajeno `403 ACCESO_PROHIBIDO`; `servicio` `403`.
- `puntaje_cli` fuera de 1–5 o comentario de más de 500 caracteres: `422`.

### `PATCH /conductores/{id_conductor}/estado` con `OCUPADO`

- Desde `DISPONIBLE`: `200`, queda `OCUPADO`, actualiza `fecha_ultimo_cambio_estado`.
- Desde `OCUPADO`: `200` idempotente, sin cambios.
- Desde `CONECTADO` o `DESCONECTADO`: `409 TRANSICION_INVALIDA`, sin cambios.
- No exige habilitación, no consulta M5, no cambia ubicación ni vehículo activo.
- Si se envía otro `id_vehiculo_activo` junto con `OCUPADO`: error de datos, sin cambios.

## Ejemplos exigidos

- Cada operación con cuerpo debe tener `example` de petición.
- Cada respuesta `2xx` debe tener `example`.
- El `PATCH /estado` debe incluir un ejemplo con `OCUPADO` además del de `CONECTADO`.
- Las respuestas reales de las operaciones 17, 18 y 19 se validan con `openapi-core`.

## Deuda documental a reportar

`specs/iteracion2-backend/contracts/token-jwt.md` sigue con la matriz anterior: lista `POST /solicitudes/{id_solicitud}` como operación 17 y describe al rol `servicio` como solo lectura. El contrato 3.0.1 permite al `servicio` escribir ofertas y calificaciones al conductor. Es un documento de Backend; esta funcionalidad no lo modifica, pero las pruebas E2E deben cubrir la matriz vigente de este archivo.
