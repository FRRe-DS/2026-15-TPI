# Operaciones de contrato para el frontend de M3

Resumen de contratos consultados. La aclaración del equipo confirma que M4 consulta el estado y la ubicación en M3; el OpenAPI M4 1.0.0 revisado está desactualizado sobre el sentido de la integración.

| Módulo | Archivo revisado | Versión |
|---|---|---|
| M3 | `docs/contract/openapi.yaml` | 3.0.1 |
| M4 | `openapi_m4.yml` | 1.0.0 |
| M5 | Grupo 4: `docs/openapi-m5-actualizado-v1.5.3.yml` | 1.5.3 |
| M6 | `openapi_m6.yml` (`FRRe-DS/2026-12-TPI@4916a14f9d`) | 4.0.0 (la finalización con coordenadas es 4.1.0) |

## Responsabilidad de cada módulo

| Módulo | Uso desde la app | Uso indirecto |
|---|---|---|
| M3 | Login de conductor, perfil, estado, solicitudes, ubicación y calificación al cliente | Recibe calificaciones de conductor desde M2; expone estado/ubicación para que M4 los consulte |
| M4 | Ninguno directo desde navegador | Consulta a M3 el estado y la ubicación del conductor |
| M5 | El conductor responde la oferta | M3 guarda la oferta y provee los IDs; la autenticación/ruta efectiva de la respuesta debe alinearse con M5 |
| M6 | Consultar viaje y acciones del conductor | M5 crea el viaje y M6 publica su ciclo de vida |
| M2 | Ninguno directo desde navegador | M2 registra en M3 la calificación del conductor |

## M3 — `docs/contract/openapi.yaml` 3.0.1

- `GET/PATCH /conductores/{id_conductor}/estado`: el PATCH admite `DESCONECTADO`, `CONECTADO`, `DISPONIBLE`, `OCUPADO`; las coordenadas `latitud` y `longitud` son opcionales pero deben viajar juntas.
- `GET /conductores/{id_conductor}/ubicacion`: devuelve última coordenada y fecha.
- `GET /conductores/{id_conductor}/solicitudes`: oferta con `oferta_id`, `solicitud_id`, `id_conductor`, tipo, coordenadas, estado `PENDIENTE`/`VENCIDA` y `vence_en`. La respuesta se envía a M5, no a una ruta de respuesta retirada en M3.
- `GET /conductores/{id_conductor}`: incluye `puntaje_promedio` y `cantidad_calificaciones`.
- `POST /conductores/{id_conductor}/calificaciones-cliente`: requiere `id_viaje`, `id_cliente`, `puntaje_cli` 1–5 y comentario opcional de hasta 500 caracteres.

## M4 — contrato 1.0.0 desactualizado

- M3 3.0.1 es explícito: M4 consulta `GET /conductores/{id_conductor}/estado` y `GET /conductores/{id_conductor}/ubicacion` en M3, con rol `servicio`. El conductor/app informa estado y, opcionalmente, coordenadas a M3 mediante `PATCH /conductores/{id_conductor}/estado`; M3 genera la fecha de actualización de ubicación.
- La aclaración del equipo confirma este sentido: M4 obtiene esos datos del backend/base de datos de M3.
- `openapi_m4.yml` 1.0.0 describe en sentido contrario `PUT /api/v1/conductores/{conductor_id}/ubicacion` y `PUT /api/v1/conductores/{conductor_id}/estado-operativo` como operaciones que M3 consume, con Bearer M1, timestamp UTC y TTL de 30 segundos. Esa parte del contrato M4 está desactualizada y debe corregirse por el equipo dueño.
- Para esta app rige el flujo M3 3.0.1: enviar a M3 y no implementar llamadas a M4 ni un push desde M3.

## M5 — Grupo 4, `docs/openapi-m5-actualizado-v1.5.3.yml` 1.5.3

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
- La usuaria confirma que el conductor responde para aceptar/rechazar. El OpenAPI identifica a M3 autenticado como emisor y exige que M5 verifique que el conductor informado sea el destinatario; el router publicado documenta variantes de scope/rol y ruta. La identidad técnica efectiva y el camino BFF deben confirmarse con M5 antes de habilitar llamadas reales (ver `research.md`, fuentes Grupo 4).
- `GET /solicitudes/{solicitud_id}` devuelve `viaje_id` cuando M6 confirma el viaje; la descripción lista acceso del cliente titular, operador o servicio, no del conductor.

Como referencia histórica, el Grupo 13 publica `Contratos/openapi.yml` v0.1.0, que corresponde a una entrega inicial y describe una operación distinta (`PATCH /ofertas/{id_oferta}/respuesta`). No usarlo como sustituto del contrato 1.5.3 sin confirmación explícita de M5.

## M6 — `openapi_m6.yml` 4.0.0

- `GET /trips` permite a `DRIVER` consultar solo sus viajes; `GET /trips/{tripId}` autoriza al conductor asignado.
- `POST /trips/{tripId}/arrived`: `PENDING_ARRIVAL → DRIVER_ARRIVED`.
- `POST /trips/{tripId}/start`: `DRIVER_ARRIVED → IN_PROGRESS`, body `{verificationToken}` obligatorio.
- `POST /trips/{tripId}/complete`: `IN_PROGRESS → COMPLETED`, body `{distanceKm}` obligatorio y coordenadas finales opcionales.
- `POST /trips/{tripId}/cancel`: body `{reason}` obligatorio, limitado por estado y rol.
- M6 exige JWT M1 con rol `DRIVER`; acciones aceptan `Idempotency-Key` y opcionalmente `If-Match`, devuelven `ETag`; errores `application/problem+json`.
- `GET /trips?state=A,B&page&pageSize(1..100)` devuelve `TripSummaryPage{items,page,pageSize,total}`. `TripSummary` no trae `requestId`, pero `Trip` (el detalle) sí, y es el que se usa para correlacionar. `POST /trips` está reservado a `SYSTEM` (M5), por lo que la app no crea el viaje.
- La ruta canónica lleva el prefijo `/api/v1`; M6 mantiene un alias sin prefijo por compatibilidad.

## Incompatibilidades que requieren acuerdo

1. El login existente usa la sesión de conductor de M3; M6 requiere credencial M1 `DRIVER`.
2. M5 describe su endpoint de respuesta como invocado por servicio M3; la UI no debe confiar el `conductor_id` del navegador.
3. La respuesta M5 no devuelve `tripId`. La lectura de solicitud con `viaje_id` no declara acceso de conductor y la lista M6 no expone `requestId`. El mecanismo está identificado (listar los viajes del conductor y comparar `Trip.requestId` con el `solicitud_id` de la oferta aceptada), pero queda pendiente de validar en integración con M6 real.
4. M3 3.0.1 y la aclaración del equipo establecen que M4 consulta estado/ubicación a M3; el OpenAPI M4 1.0.0 está desactualizado y debe alinearse. La app informa los datos a M3 y no llama a M4.
5. M6 necesita código QR y distancia para operar acciones reales; el frontend actual no obtiene esos valores.
