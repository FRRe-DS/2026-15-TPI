# Verificación conjunta de las integraciones

Este documento registra la corrida manual de los PR 5 a 9 del plan
`specs/testing-frontend-integraciones/tasks.md`. La verificación se hace contra el
entorno conjunto (M3, M4, M5 y M6), que no forma parte del CI.

> **Estado: corrida del 2026-12-03 para los seis escenarios (PR 8 y PR 9).** Las
> secciones de PR 5 a 7 todavía no tienen corrida real; lo que sigue marcado
> como «Pendiente» describe el procedimiento o la verificación estática.

## Entorno

| Dato | Valor |
|---|---|
| Fecha de la corrida | 2026-12-03 (horas en UTC) |
| M1 | Keycloak `ghcr.io/lucasbarbagallo/2026-tpi-m1/keycloak:sha-8961ea2` |
| M2 | API `ghcr.io/frre-ds/2026-01-tpi-api:sha-4d7d2ea` |
| M3 | API `ghcr.io/frre-ds/conductores-grupo15:sha-c8c3169`; frontend local `m3-frontend:local`; contrato 3.0.1 |
| M4 | API `ghcr.io/frre-ds/m4-g03:v0.1.9`; frontend demo local `m4-front-demo:local` |
| M5 | API `ghcr.io/frre-ds/2026-13-tpi:74d9d6885e892de6f35405875f4888d1dcbcbb40` |
| M6 | API `ghcr.io/frre-ds/m6-viajes-g12:sha-2dc7b57` |
| Keycloak compartido | `http://localhost:8082`, realm `ds-2026-realm` |
| Red del entorno conjunto | `tpi-integracion` |
| Credencial de servicio M5 | `grupo-02`, audiencia `grupo-13`, rol `SERVICIO` |

No registrar secretos en este documento. La credencial se pasa por variable de
entorno durante la corrida.

## Preparación común

```powershell
# 1. Token de servicio de M5 (client_credentials)
$kc = "http://<keycloak>:<puerto>/realms/ds-2026-realm/protocol/openid-connect/token"
$token = (Invoke-RestMethod -Method Post -Uri $kc -Body @{
  grant_type    = "client_credentials"
  client_id     = "grupo-02"
  client_secret = $env:M5_CLIENT_SECRET
}).access_token

# 2. Base de M5: con o sin /api/v1; el cliente agrega /api/v1 si falta
$m5 = "http://<host-m5>:<puerto>/api/v1"
$headers = @{ Authorization = "Bearer $token"; Accept = "application/json" }
```

## PR 5 — M5: ofertas y credencial de servicio

### T928 — M5 valida que `conductor_id` sea el destinatario

**Supuesto a confirmar**: un `conductor_id` que no es el destinatario de la oferta
no puede responderla.

**Verificado de forma estática y con tests**:

- El BFF arma el cuerpo con `conductor_id: sesion.idConductor`
  (`frontend/src/app/solicitudes/page.tsx`), no con un valor del navegador.
- `frontend/src/app/solicitudes/page.test.tsx` tiene el test
  `[T928] ignora un conductor_id ajeno del cuerpo y responde con el de la sesión`:
  pasar `id_conductor: uid(999)` en el cuerpo sigue enviando `conductor_id: uid(1)`
  a M5 y a M3.

**Corrida pendiente**:

```powershell
$oferta = "<oferta_id>"; $solicitud = "<solicitud_id>"
$destinatario = "<conductor_id destinatario>"
$ajeno = "<otro conductor_id>"

$cuerpoAjeno = @{
  solicitud_id = $solicitud; oferta_id = $oferta
  conductor_id = $ajeno; respuesta = "aceptado"
} | ConvertTo-Json

try {
  Invoke-WebRequest -Method Post -Uri "$m5/ofertas/$oferta/responder" `
    -Headers $headers -ContentType "application/json" -Body $cuerpoAjeno
} catch {
  $_.Exception.Response.StatusCode.value__   # esperado: 403 o 409
  $_.ErrorDetails.Message                    # body con codigo/motivo
}
```

| Request | Respuesta esperada | Respuesta observada | Conclusión |
|---|---|---|---|
| responder con `conductor_id` ajeno | rechazo (`403`/`409`) sin asignar | Pendiente | Pendiente |
| responder con el destinatario | `200` | Pendiente | Pendiente |

**Conclusión T928**: Pendiente de la corrida.

### T929 — `POST /ofertas/{oferta_id}/responder`

**Casos del contrato M5 1.5.3**: `200` con `repetida` falso y verdadero; `409` con
`solicitud_no_disponible` y `motivo` `ya_asignada`, `solicitud_cancelada` o
`ya_aceptada`; `410` con `oferta_no_vigente`.

**Verificado de forma estática y con tests**:

- `frontend/src/lib/api.m5.test.ts` conserva los tres `motivo` del 409 y el
  `codigo` del 410, además de `repetida` verdadero y falso.
- `frontend/src/components/ListadoSolicitudes.test.tsx` muestra el mensaje
  normalizado para esos cuatro casos y no reenvía la respuesta.
- `frontend/src/app/solicitudes/page.test.tsx` clasifica `ya_asignada` y
  `solicitud_cancelada` como definitivos y `ya_aceptada` como aceptación incierta.

**Corrida pendiente**:

```powershell
$cuerpo = @{
  solicitud_id = $solicitud; oferta_id = $oferta
  conductor_id = $destinatario; respuesta = "aceptado"
} | ConvertTo-Json

# 200 con repetida=false; repetir el mismo POST debe dar repetida=true
Invoke-WebRequest -Method Post -Uri "$m5/ofertas/$oferta/responder" `
  -Headers $headers -ContentType "application/json" -Body $cuerpo
```

| Caso | Cómo se provoca | Respuesta esperada | Observada | Conclusión |
|---|---|---|---|---|
| 200 nueva | primera respuesta del destinatario | `200 {"repetida": false}` | Pendiente | Pendiente |
| 200 repetida | repetir el mismo POST | `200 {"repetida": true}` | Pendiente | Pendiente |
| 409 `ya_asignada` | responder una oferta ya asignada a otro conductor | `409` con `motivo: "ya_asignada"` | Pendiente | Pendiente |
| 409 `solicitud_cancelada` | cancelar la solicitud y responder | `409` con `motivo: "solicitud_cancelada"` | Pendiente | Pendiente |
| 409 `ya_aceptada` | responder otra vez con distinta decisión | `409` con `motivo: "ya_aceptada"` | Pendiente | Pendiente |
| 410 `oferta_no_vigente` | responder después de `vence_en` | `410` con `codigo: "oferta_no_vigente"` | Pendiente | Pendiente |

**Conclusión T929**: Pendiente de la corrida.

### T930 — `GET /conductores/{id}/ofertas?estado=aceptada`

**Supuesto**: la ruta existe con prefijo `/api/v1`, devuelve un arreglo y la cuenta
de servicio `grupo-02` tiene permiso para consultarla.

**Verificado de forma estática y con tests**:

- `frontend/src/lib/api.m5.test.ts` cubre el `GET` con `estado=aceptada`,
  `cache: no-store`, el prefijo `/api/v1` con y sin sufijo en `M5_API_URL`, el
  arreglo de ofertas, la selección de la oferta aceptada entre varias y los
  errores `401`, `403` y `404`.
- `frontend/src/lib/credencialM5.test.ts` verifica que el token de `grupo-02`
  tenga la audiencia `grupo-13` y el rol `SERVICIO`; si falta alguno, el cliente
  no llama a M5.

**Corrida pendiente**:

```powershell
Invoke-RestMethod -Method Get `
  -Uri "$m5/conductores/$destinatario/ofertas?estado=aceptada" `
  -Headers $headers
# Esperado: un arreglo JSON (posiblemente vacío) con oferta_id, solicitud_id,
# conductor_id, estado y fechas.
```

| Caso | Respuesta esperada | Observada | Conclusión |
|---|---|---|---|
| cuenta de servicio `grupo-02` con `SERVICIO` y audiencia `grupo-13` | `200` con arreglo | Pendiente | Pendiente |
| token sin rol `SERVICIO` | `403` | Pendiente | Pendiente |
| URL con prefijo `/api/v1` | la ruta responde | Pendiente | Pendiente |
| URL real del entorno conjunto | confirmada | Pendiente | Pendiente |

**Conclusión T930**: Pendiente de la corrida.

## PR 6 — M6: viajes, idempotencia y tarifa

### T931 — `requestId` del viaje igual al `solicitud_id` de M3

**Supuesto a confirmar**: `Trip.requestId` es el mismo `solicitud_id` que M3
entrega en la oferta; es la base de la correlación oferta → viaje.

**Verificado de forma estática y con tests**:

- `frontend/src/lib/api.m6.ts` correlaciona solo por coincidencia exacta entre
  `requestId` y `solicitud_id`, sin usar el `tripId` de la oferta.
- `frontend/src/lib/api.m6.test.ts` cubre la coincidencia exacta, el recorrido de
  páginas, las mayúsculas y el fallo cerrado ante ambigüedad.
- `frontend/src/app/viaje/page.tsx` exige además que `driverId` sea el conductor
  autenticado antes de mostrar el viaje.

**Preparación**:

```powershell
$m6 = "http://<host-m6>:<puerto>/api/v1"
$h6 = @{ Authorization = "Bearer $env:M6_DRIVER_TOKEN"; Accept = "application/json" }
$tripId = "<tripId>"
$solicitudM3 = "<solicitud_id de la oferta aceptada>"
```

**Corrida pendiente**:

```powershell
$viaje = Invoke-RestMethod -Method Get -Uri "$m6/trips/$tripId" -Headers $h6
$viaje.requestId   # comparar con $solicitudM3
$viaje.driverId    # comparar con el id_conductor de la sesión
```

| Caso | Respuesta esperada | Observada | Conclusión |
|---|---|---|---|
| `Trip.requestId` contra el `solicitud_id` de M3 | iguales | Pendiente | Pendiente |
| `Trip.driverId` contra el `id_conductor` de la sesión | iguales | Pendiente | Pendiente |
| detalle contra el resumen de `GET /trips` | mismo `tripId` | Pendiente | Pendiente |

**Conclusión T931**: Pendiente de la corrida.

### T932 — `GET /trips` con token de conductor

**Supuesto**: la ruta lista solo los viajes del conductor autenticado, respeta el
filtro `state`, la paginación `page`/`pageSize` y el límite de 120 pedidos por
minuto.

**Verificado de forma estática y con tests**:

- `frontend/src/lib/api.m6.ts` envía `state`, `page` y `pageSize` como query, el
  token explícito y `cache: no-store`; no agrega un `driverId` a la consulta.
- `frontend/src/lib/api.m6.test.ts` cubre los filtros, la paginación y el
  `Retry-After` de un `429`.

**Corrida pendiente**:

```powershell
Invoke-RestMethod -Method Get -Headers $h6 -Uri `
  "$m6/trips?state=PENDING_ARRIVAL,DRIVER_ARRIVED,IN_PROGRESS&page=1&pageSize=50"
# Esperado: { items, page, pageSize, total } solo con viajes del conductor.
```

```powershell
# Límite de 120 pedidos por minuto
1..121 | ForEach-Object {
  try {
    Invoke-WebRequest -Method Get -Headers $h6 -Uri "$m6/trips?page=1&pageSize=1" | Out-Null
  } catch {
    $_.Exception.Response.StatusCode.value__
    $_.Exception.Response.Headers["Retry-After"]
  }
}
```

| Caso | Respuesta esperada | Observada | Conclusión |
|---|---|---|---|
| viajes de otro conductor | no aparecen | Pendiente | Pendiente |
| `state=...` | solo esos estados | Pendiente | Pendiente |
| `page`/`pageSize` | página y total coherentes | Pendiente | Pendiente |
| pedido 121 en un minuto | `429` con `Retry-After` | Pendiente | Pendiente |

**Conclusión T932**: Pendiente de la corrida.

### T933 — `arrived`, `cancel` y `complete` con `Idempotency-Key` e `If-Match`

**Supuesto**: los reintentos con la misma clave no duplican efectos; una clave
reutilizada con otro cuerpo responde `IDEMPOTENCY_KEY_REUSED`; dos pedidos
concurrentes con la misma clave responden `REQUEST_IN_PROGRESS`; `If-Match`
protege contra una versión vieja.

**Verificado de forma estática y con tests**:

- `frontend/src/lib/api.m6.ts` genera una clave estable por viaje, acción y
  cuerpo, respeta una clave explícita y envía `If-Match` cuando hay ETag.
- `frontend/src/lib/api.m6.test.ts` cubre la clave estable, el cambio de clave
  con otro cuerpo, la clave explícita y el `If-Match`.
- `frontend/src/lib/errorIntegracion.test.ts` clasifica `REQUEST_IN_PROGRESS`
  como incierto y conserva `IDEMPOTENCY_KEY_REUSED`.

**Corrida pendiente**:

```powershell
$clave = [guid]::NewGuid().ToString()
$etag = (Invoke-WebRequest -Method Get -Uri "$m6/trips/$tripId" -Headers $h6).Headers.ETag
$hAccion = $h6 + @{ "Idempotency-Key" = $clave; "If-Match" = $etag }

# Primera llegada y reintento con la misma clave y el mismo cuerpo
Invoke-WebRequest -Method Post -Uri "$m6/trips/$tripId/arrived" -Headers $hAccion
Invoke-WebRequest -Method Post -Uri "$m6/trips/$tripId/arrived" -Headers $hAccion

# Misma clave con otro cuerpo
Invoke-WebRequest -Method Post -Uri "$m6/trips/$tripId/cancel" `
  -Headers $hAccion -ContentType "application/json" `
  -Body (@{ reason = "CLIENT_NO_SHOW" } | ConvertTo-Json)
```

```powershell
# Dos pedidos concurrentes con la misma clave
$jobs = 1..2 | ForEach-Object {
  Start-Job -ScriptBlock {
    param($uri, $headers)
    try { Invoke-WebRequest -Method Post -Uri $uri -Headers $headers }
    catch { $_.Exception.Response.StatusCode.value__ }
  } -ArgumentList "$m6/trips/$tripId/arrived", $hAccion
}
$jobs | Wait-Job | Receive-Job
$jobs | Remove-Job
```

| Caso | Respuesta esperada | Observada | Conclusión |
|---|---|---|---|
| reintento con la misma clave y cuerpo | mismo resultado, sin duplicar | Pendiente | Pendiente |
| misma clave con otro cuerpo | `422 IDEMPOTENCY_KEY_REUSED` | Pendiente | Pendiente |
| dos pedidos concurrentes con la misma clave | `409 REQUEST_IN_PROGRESS` en uno | Pendiente | Pendiente |
| `If-Match` con una versión vieja | `412` sin aplicar el cambio | Pendiente | Pendiente |
| acción sin `Idempotency-Key` | M6 la exige o la genera | Pendiente | Pendiente |

**Conclusión T933**: Pendiente de la corrida.

### T934 — `complete` con `finalLatitude` y `finalLongitude` (4.1.0)

**Supuesto**: M6 calcula la distancia con las coordenadas finales y aplica la
tarifa; hay que confirmar el cálculo, qué pasa con coordenadas lejanas del
destino y si existe un tope (#163, punto 5).

**Verificado de forma estática y con tests**:

- `frontend/src/lib/api.m6.ts` acepta la forma 4.1.0
  `{ finalLatitude, finalLongitude }`, rechaza coordenadas inválidas y no mezcla
  `distanceKm` con coordenadas.
- `frontend/src/lib/api.m6.test.ts` cubre la forma 4.1.0, el rechazo de
  coordenadas inválidas y el cuerpo ambiguo.

**Corrida pendiente**:

```powershell
$cuerpo = @{
  finalLatitude  = -34.6037
  finalLongitude = -58.3816
} | ConvertTo-Json

Invoke-WebRequest -Method Post -Uri "$m6/trips/$tripId/complete" `
  -Headers $hAccion -ContentType "application/json" -Body $cuerpo
# Revisar en la respuesta o en la base de M6: distancia y tarifa calculadas.
```

| Caso | Respuesta esperada | Observada | Conclusión |
|---|---|---|---|
| coordenadas finales reales | distancia y tarifa coherentes | Pendiente | Pendiente |
| coordenadas lejanas del destino | se registra o se rechaza según contrato | Pendiente | Pendiente |
| coordenada fuera de rango | `400`/`422` sin completar | Pendiente | Pendiente |
| tope de distancia o tarifa | confirmado o reportado como ausente | Pendiente | Pendiente |

**Conclusión T934**: Pendiente de la corrida.

### T935 — Inicio con QR y eventos de viaje

**Supuestos a confirmar**: `start` exige un `verificationToken` con entropía
suficiente y de un solo uso; la app todavía no tiene el flujo para obtenerlo
(T005). M6 publica `trip.created`, `trip.completed` y `trip.cancelled` en
`m6.events` (#166).

**Verificado de forma estática y con tests**:

- `frontend/src/lib/api.m6.ts` envía `{ verificationToken }` en `POST /start` con
  su propia clave de idempotencia.
- `frontend/src/lib/api.m6.test.ts` cubre el cuerpo, la clave distinta por acción
  y el `If-Match`.
- El flujo de la app para obtener el token QR sigue diferido (T005); no se
  inventa un valor en el frontend.

**Corrida pendiente**:

```powershell
$inicio = @{ verificationToken = "<token-qr>" } | ConvertTo-Json
Invoke-WebRequest -Method Post -Uri "$m6/trips/$tripId/start" `
  -Headers $hAccion -ContentType "application/json" -Body $inicio
```

| Caso | Respuesta esperada | Observada | Conclusión |
|---|---|---|---|
| `start` con token válido | `200` y estado `IN_PROGRESS` | Pendiente | Pendiente |
| reutilizar el mismo token | rechazo, sin segundo inicio | Pendiente | Pendiente |
| token vencido o inválido | `400`/`409` | Pendiente | Pendiente |
| entropía y formato del token | suficiente y de un solo uso | Pendiente | Pendiente |
| obtención del token por la app | flujo definido con M6 | Pendiente | Pendiente |
| `trip.created` en `m6.events` | publicado con el `tripId` | Pendiente | Pendiente |
| `trip.completed` en `m6.events` | publicado con el `tripId` | Pendiente | Pendiente |
| `trip.cancelled` en `m6.events` | publicado con el `tripId` | Pendiente | Pendiente |

**Conclusión T935**: Pendiente de la corrida.

---

## PR 8 — E2E: escenarios 1 a 3

**Corrida**: 2026-12-03, entorno conjunto sobre la red `tpi-integracion`.

**Cómo se ejecutó**: `integracion-ghcr/demo.ps1` para preparar el conductor,
crear la solicitud, aceptar la oferta y completar el viaje; las lecturas puntuales
se hicieron con `Invoke-RestMethod` y `docker exec` contra los contenedores.

> Los IDs de esta sección son de la corrida y no son secretos. Las credenciales
> se pasaron por variables de entorno y no se registran en este documento.

### T941 — Escenario 1: login, CONECTADO, DISPONIBLE y ubicación en M4

**Estado**: confirmado.

| Paso | Request | Respuesta observada |
|---|---|---|
| Login del conductor del seed (`conductor.m3`) | `POST /realms/ds-2026-realm/protocol/openid-connect/token` | `200`; `iss=http://localhost:8082/realms/ds-2026-realm`, `azp=m3-desarrollo`, `aud=grupo-13,m3-bff`, `roles=CONDUCTOR`, `id_conductor=a1f3c5d7-…-0001` |
| Pasar a `CONECTADO` | `PATCH /api/v1/conductores/{id}/estado` con `{"estado":"CONECTADO"}` | `200`, `estado=CONECTADO`, `actualizado=17:00:58Z` |
| Pasar a `DISPONIBLE` con ubicación | `PATCH .../estado` con `{"estado":"DISPONIBLE","latitud":-27.4511,"longitud":-58.9867}` | `200`, `estado=DISPONIBLE`, `actualizado=17:01:00Z` |
| M4 ve al conductor | `GET http://localhost:8004/api/v1/conductores/cercanos?...tipo_vehiculo=AUTO` | `200`, 1 conductor, `distancia=0.03 km` |
| M3 tiene la ubicación | `GET http://localhost:8080/api/v1/conductores/{id}/ubicacion` | `200`, `lat=-27.451316167436417`, `lon=-58.986580701973864`, `fecha=17:01:07Z` |
| Outbox hacia M4 | `SELECT id_conductor, tipo, estado, ocurrido_en FROM aviso_m4 ...` | `ESTADO_OPERATIVO ENVIADO` a las 17:00:58 y 17:01:00; `UBICACION ENVIADO` a las 17:01:00/04/07/10 |

**Conclusión T941**: el login del seed funciona, el conductor pasa por
`CONECTADO` y `DISPONIBLE`, y M4 recibe el estado y la ubicación. La simulación
de M3 siguió actualizando la ubicación durante la corrida (varias filas
`UBICACION/ENVIADO`).

### T942 — Escenario 2: M5 ofrece, el conductor acepta, M3 OCUPADO y M4 lo recibe

**Estado**: confirmado.

| Paso | Request | Respuesta observada |
|---|---|---|
| Perfil del cliente | `GET http://localhost:8002/api/v1/clientes/{cliente1}/estado-cuenta` | `200`, `estado=ACTIVO` |
| Crear solicitud | `POST http://localhost:8005/api/v1/solicitudes` | `201`, `solicitud_id=ecdeb7bc-80fd-4789-95d0-f0e7acf14fb8`, `estado=pendiente` |
| Oferta generada | `GET http://localhost:8005/api/v1/solicitudes/{id}/ofertas` | `200`, `oferta_id=49483df6-6fd2-4081-b95c-5e9b0601b654`, `conductor_id=a1f3c5d7-…-0001`, `vence_en=17:01:46Z` |
| Aceptar | `POST http://localhost:8005/api/v1/ofertas/{oferta}/responder` | `200`, `{"repetida":false}` |
| M5 asigna | `GET .../solicitudes/{id}` | `estado=asignada`, conductor `a1f3c5d7-…-0001` |
| M3 pasa a `OCUPADO` | `GET http://localhost:8080/api/v1/conductores/{id}/estado` | `estado=OCUPADO` |
| M4 recibe el estado | Redis `CacheEstOp:{id}` | `connected=1`, `available=0`, `timestamp_evento=17:01:17.671199Z` |
| M4 deja de ofrecerlo | `GET .../conductores/cercanos` | `200`, 0 candidatos |
| Outbox | `aviso_m4` | `ESTADO_OPERATIVO ENVIADO` a las 17:01:17 |
| M6 crea el viaje | `GET http://localhost:3006/api/v1/trips/{viaje}` | `state=PENDING_ARRIVAL`, `requestId=ecdeb7bc…`, `driverId=a1f3c5d7-…-0001` |

**Conclusión T942**: confirmado. M5 valida M2, reserva en M4 y envía la oferta a
M3; al aceptar, M3 pasa a `OCUPADO`, M4 recibe `available=false` y el conductor
deja de aparecer en `/cercanos`. M5 crea el viaje en M6 con `requestId` igual al
`solicitud_id`.

### T943 — Escenario 3: M6 crea el viaje y registra llegada y finalización

**Estado**: confirmado.

| Paso | Request | Respuesta observada |
|---|---|---|
| Viaje creado | (ver T942) | `48649743-6ad2-4df8-bb45-33a20f94d876`, `PENDING_ARRIVAL` |
| Llegada | `POST http://localhost:3006/api/v1/trips/{id}/arrived` | `200`, `DRIVER_ARRIVED` |
| Inicio | `POST .../start` con `{"verificationToken":"demo-qr-…"}` | `200`, `IN_PROGRESS` |
| Finalización | `POST .../complete` con `{"finalLatitude":-27.46,"finalLongitude":-58.98}` | `200`, `COMPLETED`, `distanceKm=1.5` |
| Detalle final | `GET .../trips/{id}` | `createdAt=17:01:17.601Z`, `arrivedAt=17:01:30.523Z`, `startedAt=17:01:30.644Z`, `completedAt=17:01:30.749Z`; `closure.distanceKm=1.5` |
| Eventos | logs de M6 | `TripCreated`, `DriverArrived`, `TripStarted` y `TripCompleted` con `EVENT PUBLISHED` |
| M5 | base de M5 | la solicitud queda `asignada`; M5 solo consume `trip.cancelled`, no `trip.completed` |

**Conclusión T943**: confirmado para la finalización. M6 registró llegada, inicio
y cierre, calculó 1.5 km y publicó los cuatro eventos. La vuelta del conductor a
`DISPONIBLE` y la calificación se verificaron en los escenarios 4 y 5 (PR 9).

### Observaciones de la corrida

- M3 se ejecutó con la imagen `sha-c8c3169` y el workaround `sql_avisos_m4.py`
  (predicado literal del `ON CONFLICT`) para que la outbox no fallara.
- El token del conductor lleva `aud=grupo-13,m3-bff`: `grupo-13` para M5 y
  `m3-bff` para el BFF de M6.
- No se registraron secretos; las credenciales se leyeron de Keycloak y de
  variables server-side.

---

## PR 9 — E2E: escenarios 4 a 6 y cierre

**Corrida**: 2026-12-03, mismas imágenes y red que el PR 8 (ver «Entorno»).

**Cómo se ejecutó**: `demo.ps1` para crear y cerrar un viaje nuevo; consultas
puntuales a M3, M4 y M6, `docker exec` sobre las bases de M3/M5 y Redis de M4.
Las caídas se provocaron deteniendo o pausando el contenedor del módulo.

> Los IDs y las horas de esta sección son de la corrida. No se registran
> secretos: las credenciales se leyeron de Keycloak o de variables del host.

### T944 — Escenario 4: cierre del viaje y vuelta a `DISPONIBLE`

**Estado**: confirmado, con una corrección sobre la reserva de M4.

| Paso | Request | Respuesta observada |
|---|---|---|
| Punto de partida | `demo.ps1 reset` | M3 `DISPONIBLE`; M4 con 1 candidato a 0.67 km |
| Viaje de la corrida | `demo.ps1 nuevo` | solicitud `09473658-de0c-4fdf-bfec-930949de84a2`; oferta `59513c8b-eee7-4c5d-8bca-e3b7f1280fa0`; viaje `1124656e-1784-4625-bd9a-cef646d32bfd`; `requestId` igual al `solicitud_id` |
| Aceptación | `POST http://localhost:8005/api/v1/ofertas/{oferta}/responder` | `200`, `{"repetida":false}`; M5 queda `asignada`; M3 `OCUPADO` a las `17:19:06.364935Z` |
| Cierre | `POST http://localhost:3006/api/v1/trips/{viaje}/complete` con las coordenadas finales | `200`, `COMPLETED`, `completedAt=17:19:09.224Z`, `distanceKm=1.5` |
| Eventos en M3 | `SELECT ... FROM evento_viaje_m6 WHERE trip_id=...` | cuatro filas: `trip.created`, `trip.arrived`, `trip.started` y `trip.completed`, procesadas entre `17:19:08.165Z` y `17:19:10.182Z` |
| Vuelta de M3 | `GET /api/v1/conductores/{id}/estado` cada segundo | `17:19:09` → `OCUPADO`; `17:19:10` → `DISPONIBLE`; `actualizado=17:19:10.185608Z` |
| Aviso a M4 | Redis `CacheEstOp:{id}` y `aviso_m4` | `available=1`, `connected=1`, `timestamp_evento=17:19:10.185608Z`; outbox `ESTADO_OPERATIVO ENVIADO` |
| Reserva de M4 | Redis `CacheResTemp:{id}` | sigue `estado_temporal=RESERVADO` con `expira_en=17:29:05.036630Z`; `/cercanos` devuelve 0 hasta liberarla o vencerla |
| Recuperación de la reserva | `demo.ps1 reset` | M4 vuelve a devolver 1 candidato |

**Conclusión T944**: el consumidor de M3 (#166) procesa `trip.completed`, limpia
el viaje activo y devuelve al conductor a `DISPONIBLE` en aproximadamente un
segundo, y M4 recibe `available=1`. **Supuesto corregido**: el cierre del viaje
no libera la reserva temporal de M4; la reserva queda `RESERVADO` con
`expira_en` a 10 minutos. No se esperó el vencimiento: se liberó con
`demo.ps1 reset`. Por eso el conductor no vuelve a `/cercanos` inmediatamente
aunque su estado en M3 y M4 sea disponible. Es un hallazgo de integración
M4/M5, no un fallo de #166.

### T945 — Escenario 5: calificación del cliente con los ids de M6

**Estado**: confirmado.

| Paso | Request | Respuesta observada |
|---|---|---|
| Datos de M6 | `GET http://localhost:3006/api/v1/trips/1124656e-…` | `state=COMPLETED`, `requestId=09473658-…`, `driverId=a1f3c5d7-…-0001` |
| Identidad usada | `client_credentials` de M2 (`grupo-01`) | roles `SERVICIO,clientes-be`; es la credencial que M3 acepta para calificar en nombre del cliente |
| Estado previo | `GET http://localhost:8080/api/v1/conductores/{id}` | `puntaje_promedio=4.8`, `cantidad_calificaciones=5` |
| Calificar | `POST http://localhost:8080/api/v1/conductores/{id}/calificaciones` con `{"id_viaje":"1124656e-…","puntaje":4}` | `201`; `id=f0a52b02-8cf0-472b-afad-b534f6c25c38`, `id_viaje` igual al de M6, `fecha=17:19:56.474343Z` |
| Reintento idéntico | mismo `POST` | `201` con el mismo `id`; no se creó otra calificación |
| Estado posterior | `GET /api/v1/conductores/{id}` | `puntaje_promedio=4.67`, `cantidad_calificaciones=6` |

**Conclusión T945**: M3 acepta el `id_viaje` que devuelve M6 y registra una sola
calificación aunque se repita el pedido. El llamador es el backend de M2 con rol
`clientes-be`; el token de usuario `cliente1` no se usa porque M3 exige
`clientes-be` o `servicio` en esta ruta.

### T946 — Escenario 6: caídas, timeouts, `429` y recuperación

**Estado**: confirmado.

| Falla provocada | Respuesta observada | Recuperación |
|---|---|---|
| M4 detenido | `/health/ready` falla | vuelve a `200` en 1 s; `/cercanos` devuelve 1 candidato |
| M3 detenido | M4 sigue respondiendo y `/cercanos` devuelve 0, sin error 5xx | M3 vuelve a `200` en 2 s; `/cercanos` vuelve a 1 |
| M6 detenido | `/health` falla | vuelve a `200` en 3 s |
| M5 detenido | `/health/ready` falla | vuelve a `200` en 1 s |
| M1 detenido | el pedido de token falla; un token ya emitido sigue funcionando en M3 (`200`) | OIDC vuelve a `200` en 7 s |
| M2 pausado | `POST /solicitudes` en M5 devuelve `503` sin cuerpo tras el timeout | al reanudar, el mismo `Idempotency-Key` devuelve `201` con una sola fila |
| Mismo `requestId` en M6 | primer `POST /trips`: `201` `a691454b-72d2-402f-879c-ac9b319e2735`; segundo: `200` con el mismo `id` | no se crea un segundo viaje |
| Límite de M3 | request 121 en un minuto: `429`, `Retry-After=57` | el límite se aplica por ventana |
| Límite de M6 | request 121 en un minuto: `429`, `Retry-After=58` | el límite se aplica por ventana |

**Conclusión T946**: las caídas de M1, M3, M4, M5 y M6 se manifiestan como error
de salud o timeout controlado, y los servicios se recuperan sin reiniciar el
resto del entorno. M4 tolera M3 caído devolviendo una lista vacía. Los reintentos
probados no duplican efectos: M5 conserva una sola solicitud por
`Idempotency-Key` y M6 devuelve el mismo viaje para el mismo `requestId`. M3 y
M6 responden `429` con `Retry-After` al superar 120 pedidos por minuto.

### T947 — Cierre: resultados de los seis escenarios y supuestos

| Escenario | Resultado | Evidencia |
|---|---|---|
| 1. Login, `CONECTADO`, `DISPONIBLE` y ubicación en M4 | Confirmado | T941 |
| 2. M5 ofrece, el conductor acepta, M3 `OCUPADO` y M4 actualizado | Confirmado | T942 |
| 3. M6 crea el viaje, llegada, inicio y finalización | Confirmado | T943 |
| 4. Cierre y vuelta a `DISPONIBLE` | Confirmado con corrección: M3 vuelve solo; M4 conserva la reserva temporal | T944 |
| 5. Calificación con los ids de M6 | Confirmado | T945 |
| 6. Caídas, timeouts, `429` y recuperación | Confirmado sin duplicar efectos en M5/M6 | T946 |

**Supuestos de #168 confirmados o corregidos**:

| Supuesto | Resultado |
|---|---|
| `Trip.requestId` es igual al `solicitud_id` de M3 | Confirmado en T942 y T944 |
| M6 publica `trip.created`, `trip.arrived`, `trip.started` y `trip.completed` | Confirmado en T944 |
| `trip.completed` devuelve el conductor de M3 a `DISPONIBLE` | Confirmado en T944 (aproximadamente 1 s) |
| M4 recibe el estado disponible del conductor | Confirmado: `available=1` en `CacheEstOp` |
| El cierre libera la reserva de M4 | **Corregido**: no la libera; queda `RESERVADO` con TTL de 10 minutos (no se esperó el vencimiento) |
| M5 cierra la solicitud cuando M6 completa el viaje | **Corregido**: M5 solo consume `trip.cancelled`; la solicitud queda `asignada` |
| La calificación usa el `id_viaje` de M6 y no duplica al reintentar | Confirmado en T945 |
| M5 no duplica una solicitud al reintentar después de un timeout | Confirmado en T946 |
| M6 no duplica un viaje con el mismo `requestId` | Confirmado en T946 |
| M3 y M6 aplican `429` con `Retry-After` | Confirmado: 57 s y 58 s respectivamente |
| Un token ya emitido sigue funcionando si M1 se cae | Confirmado en T946 |

**Hallazgos abiertos fuera de esta suite**:

- La reserva de M4 no se libera al completar el viaje; el conductor no vuelve a
  `/cercanos` hasta que la reserva se libere o venza (TTL de 10 minutos; no se
  esperó el vencimiento). Debe acordarse con M4/M5 si el cierre del viaje
  dispara una liberación explícita.
- M5 deja la solicitud en `asignada` después de `trip.completed`; solo consume
  `trip.cancelled`. No se corrige en Testing.

No se agregaron jobs de CI ni se registraron secretos en esta corrida.
