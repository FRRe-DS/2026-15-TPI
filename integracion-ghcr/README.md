# Integración GHCR — M1, M2, M3, M4, M5 y M6

Este directorio levanta los módulos externos con las imágenes publicadas en
GHCR y el **backend de M3** con su imagen publicada. El frontend de M3 se sigue
construyendo localmente porque no está publicado en GHCR.

La idea es conectar todo a una red externa común, `tpi-integracion`, para que:

- M3 pueda validar tokens contra el Keycloak compartido de M1.
- M4, M5 y M2 puedan llamar a la API de M3 por el nombre `api`.
- M5 pueda llamar a M4, M6 y M2 por sus nombres de servicio.

```
M1 Keycloak (8082)
        ▲
        │ JWKS / issuer
M3 api (8080) ◄──── M4 api (8004) ◄──── M4 front (3002)
        ▲                 ▲
        │                 │
       M5 api (8005) ─────┘
        │
        ├──► M6 api (3006)
        └──► M2 api (8002)
```

> **Demo:** la guía paso a paso está en [`GUIA-DEMO.md`](./GUIA-DEMO.md). El
> script `demo.ps1` ejecuta los mismos pasos por consola.

---

## 1. Requisitos

- Docker Desktop con Compose v2.
- El stack de M3 configurado en el `.env` de la raíz (el mismo que usás para
  `docker compose up`).
- Las imágenes son públicas: no hace falta `docker login`.

> Por defecto, el backend de M3 se descarga de GHCR y solo el frontend se
> construye localmente. Con `-BuildM3` también se construye el backend.

---

## 2. Crear la red compartida

Una sola vez:

```powershell
docker network inspect tpi-integracion *> $null
if ($LASTEXITCODE -ne 0) { docker network create tpi-integracion }
```

---

## 3. Configurar este compose

```powershell
cd integracion-ghcr
Copy-Item .env.example .env
notepad .env
```

Completá como mínimo:

| Variable | Para qué |
|---|---|
| `M1_KEYCLOAK_ADMIN_PASSWORD` | Administrador de Keycloak. |
| `M4_M3_CLIENT_SECRET` | Secreto del cliente `grupo-03` (M4 → M3, rol `ubicacion-be`). |
| `M5_DB_ROOT_PASSWORD` | Root de MySQL de M5. |
| `M5_DB_PASSWORD` | Usuario de MySQL de M5. |
| `M5_KEYCLOAK_CLIENT_SECRET` | Secreto del cliente que M5 usa hacia M3. |
| `M6_DB_PASSWORD` | PostgreSQL de M6. |

Los secretos de los clientes están en el realm de M1:
`keycloak/realm-config/ds-2026-realm.json` del repo
[`lucasbarbagallo/2026-TPI-M1`](https://github.com/lucasbarbagallo/2026-TPI-M1).

---

## 4. Orden de arranque

> Atajo: `.\start.ps1` hace los pasos 4.1 a 4.3 en orden, reconstruye el
> frontend de M3 y el front de M4, y levanta el broker local de eventos
> (`-SinEventos` para omitirlo). Para detener: `.\stop.ps1`. El recorrido de la
> exposición está en `presentacion.ps1`.

### 4.1. Primero M1

```powershell
docker compose up -d m1-keycloak
```

Esperá a que el healthcheck pase:

```powershell
docker compose ps m1-keycloak
Invoke-RestMethod http://localhost:8082/realms/ds-2026-realm/.well-known/openid-configuration
```

El `issuer` debe ser `http://localhost:8082/realms/ds-2026-realm`.

### 4.2. Después M3, apuntando a M1

Desde la **raíz del repo**:

```powershell
docker compose `
  -f docker-compose.yml `
  -f integracion-ghcr/compose.m3-m1.yml `
  -f integracion-ghcr/compose.m3-image.yml `
  up -d
```

`compose.m3-image.yml` reemplaza el build del backend por la imagen publicada
`ghcr.io/frre-ds/conductores-grupo15:sha-c8c3169`. Si querés construir el
backend localmente, omití ese archivo (o usá `.\start.ps1 -BuildM3`).

Esto levanta el stack normal de M3, pero la API usa `m1-keycloak` y se suma a la
red `tpi-integracion`. El Keycloak local de M3 (`8081`) sigue arrancando porque
el compose base lo necesita, pero la API no lo usa.

> No uses `docker-compose.integracion.yml` al mismo tiempo: ese archivo también
> crea un `m1-keycloak` y chocaría en el puerto `8082`.

### 4.3. Después el resto de los módulos

```powershell
cd integracion-ghcr
docker compose up -d
```

Los eventos quedan **apagados por defecto**: `M5_RABBITMQ_URL` y
`M6_RABBITMQ_URL` están vacíos. No hay Celery ni worker aparte: M5 consume en un
hilo del propio proceso y M6 publica desde su outbox en el mismo proceso.

Para la demo hay dos caminos.

**Broker externo (recomendado).** Poné la misma URL en el `.env` de esta
carpeta y no levantes el perfil `eventos`:

```env
M5_RABBITMQ_URL=amqp://usuario:clave@host-broker:5672/
M6_RABBITMQ_URL=amqp://usuario:clave@host-broker:5672
```

M5 declara el exchange `m6.events`, la cola `m5.g13.trip.cancelled` y su
binding; no hace falta crearlos a mano.

**Broker local incluido (solo para pruebas).** Levantá el perfil `eventos` y
apuntá **las dos** URLs al mismo broker de M6:

```powershell
docker compose --profile eventos up -d
```

```env
M5_RABBITMQ_URL=amqp://m6:m6@m6-rabbitmq:5672
M6_RABBITMQ_URL=amqp://m6:m6@m6-rabbitmq:5672
```

> No uses dos brokers separados: M6 publica en `m6.events` y M5 tiene que
> consumir de ese mismo broker. Por eso el compose solo trae `m6-rabbitmq` para
> los eventos de viaje.

### 4.4. Datos de prueba de M4 (opcional)

```powershell
docker compose exec m4-api python -m app.seed
```

M5 crea sus tablas solo con `m5-init`, no hace falta un paso manual. Si borrás
el volumen de MySQL (`docker compose down -v`), volvé a ejecutar el init:

```powershell
docker compose up -d --force-recreate m5-init
```

### 4.5. Interruptores para la demo

| Función | Variables | Dónde | Por defecto |
|---|---|---|---|
| Avisos M3 → M4 (outbox) | `M4_BASE_URL=http://m4-api:8000`, `M1_TOKEN_URL=http://m1-keycloak:8080/realms/ds-2026-realm/protocol/openid-connect/token`, `M1_CLIENT_ID=grupo-15`, `M1_CLIENT_SECRET=<secreto>` | `.env` de la raíz | encendido por el override (falta `M1_CLIENT_SECRET`) |
| Movimiento simulado de ubicación | `SIMULACION_MOVIMIENTO_ACTIVA=true`, `SIMULACION_INTERVALO_SEGUNDOS=5` | `.env` de la raíz | encendido por el override |
| Eventos de M6 (`m6.events`) | `M6_RABBITMQ_URL=amqp://...` | `.env` de `integracion-ghcr` | broker local (`.env.example`) |
| Consumo de cancelaciones en M5 | `M5_RABBITMQ_URL=amqp://...` | `.env` de `integracion-ghcr` | broker local (`.env.example`) |
| BFF de la UI de M3 → M5 | `M5_CLIENT_SECRET=<secreto de grupo-02>` | `.env` de la raíz | encendido si está el secreto |
| Aceptar/rechazar ofertas desde la UI | `M5_RESPUESTA_HABILITADA=true` | override de integración | encendido para la demo |
| Iniciar/finalizar viaje sin QR en la UI | `M6_INICIO_SIN_QR=true` + `PERMITIR_DEMO=true` | override de integración | encendido para la demo |

> Los avisos y la simulación se leen del `.env` de la **raíz** porque M3 se
> levanta desde `docker-compose.yml`. Los eventos de M5/M6 se leen del `.env`
> de esta carpeta.

Después de cambiar estas variables, recreá los contenedores afectados:

```powershell
# M3, desde la raíz
docker compose `
  -f docker-compose.yml `
  -f integracion-ghcr/compose.m3-m1.yml `
  -f integracion-ghcr/compose.m3-image.yml `
  up -d --force-recreate api

# M5/M6, desde integracion-ghcr
docker compose up -d --force-recreate m5-api m6-api
```

### 4.6. Ajustes de Keycloak para la demo

Se hacen una vez sobre el realm `ds-2026-realm`. Si se borra el volumen de
Keycloak, hay que repetirlos.

| Ajuste | Por qué |
|---|---|
| Agregar el rol `ubicacion-be` al service account de `grupo-13` | M5 lo necesita, además de `solicitud-be`, para `GET /conductores/{id}/estado` en M3 y poder crear el viaje en M6. |
| Agregar el client scope `m5-token` a los *default client scopes* de `m3-desarrollo` | El token de `cliente1` y de la UI debe llevar `aud: grupo-13`; si no, M5 responde `401 Token inválido`. |
| Agregar el mapper de audiencia `m3-bff` al scope `m3-token` | El BFF de M3 exige que el token de sesión esté dirigido a M6; sin esto, `/viaje` muestra “La sesión no está autorizada para el servicio de viajes”. |

El resto de los roles ya viene en el realm de M1: `grupo-03` tiene
`ubicacion-be` para M4 → M3 y `grupo-15` tiene `conductores-be` para M3 → M4.

---

## 5. Verificación

| Servicio | URL |
|---|---|
| M1 Keycloak | `http://localhost:8082/realms/ds-2026-realm/.well-known/openid-configuration` |
| M3 API | `http://localhost:8080/salud` |
| M4 API | `http://localhost:8004/health/ready` |
| M4 proxy (M5 → M4) | `http://localhost:8006/health/ready` |
| M4 front | `http://localhost:3002` |
| M5 API | `http://localhost:8005/health/ready` |
| M6 API | `http://localhost:3006/health` |
| M2 API | `http://localhost:8002/health` |

Token de servicio para probar M3. Para `GET /conductores` usá `grupo-03`
(rol `ubicacion-be`), no `grupo-15`: ese último es el cliente propio de M3
(`conductores-be`) y no autoriza lecturas:

```powershell
$body = @{
  grant_type    = "client_credentials"
  client_id     = "grupo-03"
  client_secret = "<secreto-de-grupo-03>"
}
$token = (Invoke-RestMethod -Method Post `
  -Uri "http://localhost:8082/realms/ds-2026-realm/protocol/openid-connect/token" `
  -Body $body).access_token

Invoke-RestMethod http://localhost:8080/api/v1/conductores `
  -Headers @{ Authorization = "Bearer $token" }
```

### Roles de M1 que usa cada módulo

M3 no mapea el rol `SERVICIO` en mayúscula. Para que M3 autorice una llamada,
el token tiene que traer el rol `*-be` correspondiente:

| Módulo | Cliente | Rol | Operación en M3 |
|---|---|---|---|
| M4 | `grupo-03` (o `grupo-14`) | `ubicacion-be` | `GET /conductores`, detalle, `/estado`, `/ubicacion` |
| M5 | `grupo-13` (o `grupo-04`) | `solicitud-be` | `POST /solicitudes/ofertas/lotes` |
| M2 | `grupo-01` (o `grupo-17`) | `clientes-be` | `POST /conductores/{id}/calificaciones` |
| M3 | `grupo-15` | `conductores-be` | Llamadas salientes de M3 |

> **Ojo con M5:** `solicitud-be` habilita el envío de ofertas, pero **no**
> `GET /conductores/{id}/estado`, que M3 restringe a `servicio`, `ubicacion-be`,
> `operador` o el propio conductor. Si M5 necesita consultar el vehículo activo,
> agregá `ubicacion-be` al service account de `grupo-13` en Keycloak, o usá un
> cliente que tenga ambos roles.

---

## 6. Qué flujos se pueden probar

| Flujo | Cómo |
|---|---|
| **M4 → M3** | M4 lee conductores, estado y ubicación de M3. Abrí `http://localhost:3002`, generá un token con `grupo-03` (como en el ejemplo de arriba) y pegalo en el campo **Token** de la UI. El front de M4 es un simulador: no hace login, solo usa el token que le pegás. |
| **M5 → M3** | M5 envía lotes de ofertas a `POST /api/v1/solicitudes/ofertas/lotes` y consulta el vehículo activo en `GET /api/v1/conductores/{id}/estado`. |
| **Frontend M3 → M5** | El BFF del frontend de M3 puede responder ofertas en M5. En el `.env` de la raíz definí `M5_CLIENT_SECRET=<secreto de grupo-02>`. El resto (`M5_API_URL`, `M5_KEYCLOAK_URL`, `M5_CLIENT_ID`) ya lo setea el override. |
| **M2 → M6** | M2 consulta el historial de viajes en M6. |
| **M6** | Ciclo de vida del viaje con tokens de conductor de M1. |

### Notas para probar M5

- `POST /api/v1/solicitudes` pide un token de **cliente** (`CLIENTE` y un `sub`
  UUID). Con ese pedido, M5 valida la cuenta en M2, busca candidatos en M4 y
  envía el lote de ofertas a M3. No necesita M7.
- `POST /api/v1/solicitudes/estimacion` sí necesita M7. Como M7 no está en este
  compose, ese endpoint responde `503 M7 no configurado`.
- Para probar solo la recepción de ofertas en M3, llamá directamente a
  `POST /api/v1/solicitudes/ofertas/lotes` con un token de `grupo-13`
  (`solicitud-be`).

### Flujo completo: cliente → M5 → M4 → M3

Requisito previo: cargar la seed de M4 (`docker compose exec m4-api python -m app.seed`).

> Las credenciales de `cliente1`, `conductor.m3` y `operador.m3` son de
> desarrollo, definidas en el realm de M1. No usarlas fuera de un entorno local.

```powershell
# 1) Token de un cliente de prueba del realm de M1
$clienteBody = @{
  grant_type = "password"
  client_id  = "m3-desarrollo"
  username   = "cliente1"
  password   = "cliente1-contrasena-de-desarrollo"
}
$clienteToken = (Invoke-RestMethod -Method Post `
  -Uri "http://localhost:8082/realms/ds-2026-realm/protocol/openid-connect/token" `
  -Body $clienteBody).access_token

# 2) Crear el perfil en M2 (si es la primera vez)
$perfil = @{ nombre = "Ana"; apellido = "Perez"; telefono = "3624000000" } | ConvertTo-Json
Invoke-RestMethod -Method Post -Uri "http://localhost:8002/api/v1/clientes" `
  -Headers @{ Authorization = "Bearer $clienteToken"; "Idempotency-Key" = [guid]::NewGuid().ToString() } `
  -ContentType "application/json" -Body $perfil

# 3) Crear la solicitud en M5
$solicitud = @{
  origen_latitud  = -27.4511
  origen_longitud = -58.9867
  destino_latitud = -27.4600
  destino_longitud = -58.9800
  tipo_vehiculo   = "AUTO"
} | ConvertTo-Json
Invoke-RestMethod -Method Post -Uri "http://localhost:8005/api/v1/solicitudes" `
  -Headers @{ Authorization = "Bearer $clienteToken"; "Idempotency-Key" = [guid]::NewGuid().ToString() } `
  -ContentType "application/json" -Body $solicitud
```

M5 valida la cuenta en M2, busca candidatos en M4 y envía el lote de ofertas a M3.
Esperá unos segundos y verificá en M3 con un token de operador:

```powershell
$operadorBody = @{
  grant_type = "password"
  client_id  = "m3-desarrollo"
  username   = "operador.m3"
  password   = "operador_pass"
}
$operadorToken = (Invoke-RestMethod -Method Post `
  -Uri "http://localhost:8082/realms/ds-2026-realm/protocol/openid-connect/token" `
  -Body $operadorBody).access_token

Invoke-RestMethod `
  "http://localhost:8080/api/v1/conductores/<id_conductor>/solicitudes" `
  -Headers @{ Authorization = "Bearer $operadorToken" }
```

> Los IDs de conductor de la seed de M4 pueden no coincidir con los de la seed
> de M3. Las ofertas se guardan igual en M3; para verlas, usá el ID que devolvió
> M4 en `GET /api/v1/solicitudes/{solicitud_id}/ofertas` de M5.

---

## 7. Límites conocidos

1. **La UI de M3 ahora usa M1.** El override apunta el frontend a
   `ds-2026-realm` con el cliente público `m3-desarrollo`. Iniciá sesión con
   `conductor.m3` / `conductor_pass`. La página **Conductores** es una vista de
   operador y devuelve `403` para un conductor; usá las pestañas **Estado**,
   **Solicitudes**, **Viaje** y **Ubicación**, o la UI de M4 para la vista de
   operador.
2. **No está la imagen del front de M2.** Solo se levanta la API de M2.
3. **M2 no llama a M3 para calificaciones.** M2 guarda sus calificaciones en su
   propio MongoDB. La frontera M2 → M3 que describe el contrato de M3 no está
   implementada del lado de M2.
4. **M4 tiene el OpenAPI 1.0.0 desactualizado.** El flujo confirmado es
   M4 → M3 (lectura). Si alguna ruta no coincide, revisá primero
   `GET /conductores`, `GET /conductores/{id}`, `/estado` y `/ubicacion`.
5. **M3 no llama a M6.** M6 lo usa el frontend; no forma parte de las fronteras
   del backend de M3.
6. **M5 necesita dos roles distintos.** `solicitud-be` habilita el envío de
   ofertas, pero `GET /conductores/{id}/estado` exige `ubicacion-be` (o
   `servicio`). Si M5 va a consultar el vehículo activo, agregá `ubicacion-be`
   al service account de `grupo-13` en Keycloak.
7. **Eventos con broker local** (`-SinEventos` los omite). No hay Celery ni worker aparte: M5 consume
   en un hilo del proceso y M6 publica desde su outbox en el mismo proceso. Para
   la demo hace falta un broker externo (`M5_RABBITMQ_URL` y `M6_RABBITMQ_URL`)
   o levantar el perfil `eventos` de este compose.
8. **Adaptador M4/M5.** La imagen actual de M5 envía `Idempotency-Key`, pero la
   imagen actual de M4 exige `idempotencyKey`; sin traducción, M4 responde `422`
   al reservar y M5 no despacha. `m4-proxy` (Nginx) traduce ese header y M5
   apunta a `http://m4-proxy:8080`. Se puede eliminar cuando M5 o M4 corrijan
   el nombre del header.
9. **Workaround de `aviso_m4`.** La imagen `sha-c8c3169` usa un predicado
   parametrizado en el `ON CONFLICT` que a veces no infiere el índice parcial y
   hace fallar el worker de simulación. `compose.m3-image.yml` monta
   `sql_avisos_m4.py` con un literal. Cuando la imagen lo corrija, se puede
   quitar el mount. `.\demo.ps1 arreglar-esquema` queda como fallback.

---

## 8. Detener

```powershell
# Módulos de este compose
cd integracion-ghcr
docker compose down

# M3
cd ..
docker compose `
  -f docker-compose.yml `
  -f integracion-ghcr/compose.m3-m1.yml `
  -f integracion-ghcr/compose.m3-image.yml `
  down
```

`down` conserva los volúmenes. Para borrar también los datos:

```powershell
docker compose down -v
```

La red `tpi-integracion` no se borra automáticamente porque es externa:

```powershell
docker network rm tpi-integracion
```

---

## 9. Archivos

| Archivo | Qué hace |
|---|---|
| `compose.yml` | M1, M2, M4, M5 y M6 con sus bases y puertos. |
| `compose.m3-m1.yml` | Override de M3 para usar M1 y unirse a la red compartida. |
| `compose.m3-image.yml` | Usa la imagen publicada del backend de M3 en GHCR. |
| `m4-mapa/` | Front de M4 con una capa de solo lectura que muestra a los conductores de M3. |
| `presentacion.ps1` | Recorrido interactivo para la exposición. |
| `m4-proxy.conf` | Traduce `Idempotency-Key` (M5) a `idempotencyKey` (M4). |
| `sql_avisos_m4.py` | Workaround del `ON CONFLICT` de `aviso_m4` para la imagen de M3. |
| `GUIA-DEMO.md` | Guía paso a paso de la demo de integración. |
| `demo.ps1` | Guion ejecutable: reset, solicitud, aceptar, completar, cancelar y eventos. |
| `start.ps1` | Crea la red y levanta todo en orden. `-BuildM3` construye el backend. |
| `stop.ps1` | Detiene los módulos y M3. |
| `.env.example` | Variables, imágenes y puertos. |
