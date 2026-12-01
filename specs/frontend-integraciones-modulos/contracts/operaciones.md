# Operaciones de contrato para el frontend de M3

Resumen de las versiones consultadas en los archivos disponibles en `Downloads` al 30/11/2026. No reemplaza el OpenAPI publicado por cada módulo; antes de implementar cada cliente, cotejar la última versión acordada.

| Módulo | Archivo revisado | Versión |
|---|---|---|
| M3 | `docs/contract/openapi.yaml` | 3.0.1 |
| M4 | `openapi_m4.yml` | 1.0.0 |
| M5 | `openapi-m5-actualizado.yml` | 1.5.0 |
| M6 | `openapi_m6.yml` | 1.0.0 |

## Responsabilidad de cada módulo

| Módulo | Uso desde la app | Uso indirecto |
|---|---|---|
| M3 | Login de conductor, perfil, estado, solicitudes, ubicación y calificación al cliente | Recibe calificaciones de conductor desde M2; debe publicar disponibilidad/ubicación a M4 |
| M4 | Ninguno directo desde navegador | M3 actualiza estado y ubicación con identidad de servicio |
| M5 | Responder oferta | M3 guarda oferta y provee los IDs de la respuesta |
| M6 | Consultar viaje y acciones del conductor | M5 crea el viaje y M6 publica su ciclo de vida |
| M2 | Ninguno directo desde navegador | M2 registra en M3 la calificación del conductor |

## M3 — `docs/contract/openapi.yaml` 3.0.1

- `GET/PATCH /conductores/{id_conductor}/estado`: el PATCH admite `DESCONECTADO`, `CONECTADO`, `DISPONIBLE`, `OCUPADO`; las coordenadas `latitud` y `longitud` son opcionales pero deben viajar juntas.
- `GET /conductores/{id_conductor}/ubicacion`: devuelve última coordenada y fecha.
- `GET /conductores/{id_conductor}/solicitudes`: oferta con `oferta_id`, `solicitud_id`, `id_conductor`, tipo, coordenadas, estado `PENDIENTE`/`VENCIDA` y `vence_en`. La respuesta se envía a M5, no a una ruta de respuesta retirada en M3.
- `GET /conductores/{id_conductor}`: incluye `puntaje_promedio` y `cantidad_calificaciones`.
- `POST /conductores/{id_conductor}/calificaciones-cliente`: requiere `id_viaje`, `id_cliente`, `puntaje_cli` 1–5 y comentario opcional de hasta 500 caracteres.

## M4 — `openapi_m4.yml` 1.0.0

- `PUT /api/v1/conductores/{conductor_id}/ubicacion`: consumidor M3; body `{latitud, longitud, timestamp_ubicacion}` UTC; respuesta 200/201; timestamp viejo o mismo timestamp con coordenadas distintas puede responder 409; TTL 30 segundos.
- `PUT /api/v1/conductores/{conductor_id}/estado-operativo`: consumidor M3; body incluye `connected`, `available` y opcionalmente `event_id`, `timestamp_evento`; procesamiento sin timestamp depende de entrega ordenada.
- Ambas operaciones usan Bearer emitido/validado por M1; el contrato no fija el rol/scope de M3.
- Por tanto, la UI envía datos a M3. No agregar `M4_API_URL` ni token de servicio al navegador; la propagación M3→M4 se valida con el backend.

## M5 — `openapi-m5-actualizado.yml` 1.5.0

- `GET /conductores/{conductor_id}/ofertas`: consulta de ofertas del conductor; schema resumido `oferta_id`, `solicitud_id`, `conductor_id`, estado y fechas.
- `POST /ofertas/{oferta_id}/responder`: body obligatorio:

  ```json
  {
    "solicitud_id": "UUID",
    "oferta_id": "UUID",
    "conductor_id": "UUID",
    "respuesta": "aceptado"
  }
  ```

- Responde `200 { "repetida": false|true }`; contempla 400, 401, 403, 404, 409 y 410. M5 reconoce respuestas repetidas y controla vencimiento/conflicto.
- La descripción indica “servicio M3 autenticado” como emisor. El modo de autorización exacto para un BFF de Next y la vinculación de conductor deben confirmarse antes de implementar.
- `GET /solicitudes/{solicitud_id}` devuelve `viaje_id` cuando M6 confirma el viaje; la descripción lista acceso del cliente titular, operador o servicio, no del conductor.

## M6 — `openapi_m6.yml` 1.0.0

- `GET /trips` permite a `DRIVER` consultar solo sus viajes; `GET /trips/{tripId}` autoriza al conductor asignado.
- `POST /trips/{tripId}/arrived`: `PENDING_ARRIVAL → DRIVER_ARRIVED`.
- `POST /trips/{tripId}/start`: `DRIVER_ARRIVED → IN_PROGRESS`, body `{verificationToken}` obligatorio.
- `POST /trips/{tripId}/complete`: `IN_PROGRESS → COMPLETED`, body `{distanceKm}` obligatorio y coordenadas finales opcionales.
- `POST /trips/{tripId}/cancel`: body `{reason}` obligatorio, limitado por estado y rol.
- M6 exige JWT M1 con rol `DRIVER`; acciones aceptan `Idempotency-Key` y opcionalmente `If-Match`, devuelven `ETag`; errores `application/problem+json`.
- `GET /trips` lista `TripSummary` sin `requestId`; `POST /trips` está reservado a `SYSTEM` (M5), por lo que la app no crea el viaje.

## Incompatibilidades que requieren acuerdo

1. El login existente usa la sesión de conductor de M3; M6 requiere credencial M1 `DRIVER`.
2. M5 describe su endpoint de respuesta como invocado por servicio M3; la UI no debe confiar el `conductor_id` del navegador.
3. La respuesta M5 no devuelve `tripId`. La lectura de solicitud con `viaje_id` no declara acceso de conductor; la lista M6 no expone `requestId`. Definir un flujo autorizado de correlación.
4. El contrato M4 asigna la escritura de ubicación/estado a M3 backend, aunque documentación previa del repo decía que M3 no tenía llamadas salientes. Confirmar cuál implementación y contrato están vigentes.
5. M6 necesita código QR y distancia para operar acciones reales; el frontend actual no obtiene esos valores.
