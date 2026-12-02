# Frontend — Módulo M3 (Conductores y Vehículos)

Interfaz web construida con **Next.js 16**, **React 19** y **TypeScript 5.9**. Incluye la app del conductor (login, estado, solicitudes, viaje y ubicación simulada) y el listado de conductores para operador y servicio.

## Requisitos previos

- Node.js 24 LTS (ver `.nvmrc`)
- npm

## Instalación

```bash
cd frontend
npm ci
cp .env.example .env.local
```

> El repositorio incluye `package-lock.json`; usá `npm ci` para instalar exactamente las versiones del lockfile.

## Variables de entorno

Las variables se leen en el servidor de Next. No llegan al navegador y no deben llevar el prefijo `NEXT_PUBLIC_`.

| Variable | Descripción |
|---|---|
| `USE_MOCK` | `true` usa datos simulados deterministas; `false` intenta llamadas reales a M3. |
| `API_URL` | URL base de la API de M3. Por defecto `http://localhost:8080/api/v1`. |
| `KEYCLOAK_URL` | URL **interna** de Keycloak para el login y la API de M3. Por defecto `http://localhost:8081`. |
| `KEYCLOAK_PUBLIC_URL` | URL pública con la que Keycloak firma el `iss` del token. En Compose, `http://localhost:8081`. |
| `KEYCLOAK_ISSUER` | Emisor esperado al verificar la cookie (`iss`). Si falta, se deriva de `KEYCLOAK_PUBLIC_URL`/`KEYCLOAK_URL` y `KEYCLOAK_REALM`. |
| `KEYCLOAK_JWKS_URL` | JWKS para verificar la firma RS256 de la cookie. Si falta, se deriva de `KEYCLOAK_URL` y el realm. |
| `KEYCLOAK_REALM` | Realm de login. Por defecto `m3` en el stack local; `ds-2026-realm` para el realm compartido. |
| `KEYCLOAK_CLIENT_ID` | Cliente de login. `m3-api` (confidencial) en local o `m3-desarrollo` (público, password grant) en el realm compartido. `m3-front` es el cliente público de Authorization Code + PKCE S256 y no se usa en este login server-side. La cookie se acepta solo si `azp` coincide con este valor. |
| `KEYCLOAK_CLIENT_SECRET` | Secreto de `m3-api`. Debe quedar vacío con `m3-desarrollo`; `m3-front` no se usa para password grant. |
| `TEST_USER` / `TEST_PASSWORD` | Usuario de servicio u operador que usa el listado de conductores (`GET /conductores`). No es el login del conductor. |
| `M5_KEYCLOAK_URL` | **Server-only (BFF).** Keycloak que emite el token de servicio de M5. **Obligatorio**: no cae a `KEYCLOAK_URL` para no enviar el secreto a otro emisor (#163.7). |
| `M5_KEYCLOAK_REALM` | Realm del token de servicio. Por defecto `ds-2026-realm`. |
| `M5_CLIENT_ID` | Cliente de servicio de M5. Por defecto `grupo-02`. |
| `M5_CLIENT_SECRET` | Secreto de `grupo-02`. Obligatorio para responder ofertas reales; nunca se expone al navegador. |
| `M5_AUDIENCE` | Audiencia exigida en el token de servicio. Por defecto `grupo-13`. |
| `M5_API_URL` | **Server-only (BFF).** URL base de M5 para responder ofertas, con o sin el sufijo `/api/v1` (el cliente lo completa, como fija `servers` del contrato 1.5.3). La respuesta usa la credencial de servicio; la verificación de pertenencia se hace antes contra M3. |
| `M5_RESPUESTA_HABILITADA` | **Server-only (BFF).** `true` habilita la escritura real en M5. Por defecto `false` hasta que T002 cierre (#163.11). |
| `M6_API_URL` | **Server-only (BFF).** URL base de M6 para ciclo de vida de viajes. Incluir el prefijo `/api/v1` (ruta canónica; el alias sin prefijo puede retirarse). La credencial del conductor se toma de la sesión, pero la autenticación real de M6 no está validada (T001) y el flujo sigue bloqueado por T003/T005. |
| `M6_AUDIENCE` | **Server-only (BFF).** Audiencia o `azp` que M6 confirme para el token del conductor. Sin valor, la credencial de M6 queda bloqueada (#163.4). |

## Modo demo (`USE_MOCK=true`)

Permite probar el flujo del conductor con datos simulados deterministas, sin depender de servicios reales M3/M5/M6. En `.env.local`:

```env
USE_MOCK=true
```

Luego iniciá el servidor de desarrollo:

```bash
npm run dev
```

Abrí `http://localhost:3000/login`. En este modo:

- El listado de `/` usa `src/mocks/conductores.mock.ts`.
- `/estado`, `/solicitudes` y `/viaje` usan `src/mocks/conductor.mock.ts`.
- Fixtures deterministas cubren casos de éxito/error para M3/M5/M6 en tests/mocks (`MOCK_M3_RESPUESTAS`, `MOCK_M5_RESPUESTAS`, `MOCK_M6_RESPUESTAS`).
- Los cambios son simulados y no se guardan en ninguna API.
- **No prueba autorización real** de M5/M6 ni resuelve gates externos.

> `USE_MOCK=true` es solo para desarrollo y pruebas. No lo uses en producción.

## Modo real (`USE_MOCK=false`)

Requiere la API de M3 y Keycloak disponibles. La forma más simple es levantar el stack completo desde la raíz del repositorio:

```bash
cp .env.example .env
# Completar las variables del .env
docker compose up --build
```

Configurá `.env.local` para apuntar a esos servicios (valores server-only, sin `NEXT_PUBLIC_*`). Esta configuración conserva el realm local `m3` y la API de M3 funcionando:

```env
USE_MOCK=false
API_URL=http://localhost:8080/api/v1
KEYCLOAK_URL=http://localhost:8081
KEYCLOAK_PUBLIC_URL=http://localhost:8081
KEYCLOAK_ISSUER=http://localhost:8081/realms/m3
KEYCLOAK_JWKS_URL=http://localhost:8081/realms/m3/protocol/openid-connect/certs
KEYCLOAK_REALM=m3
KEYCLOAK_CLIENT_ID=m3-api
KEYCLOAK_CLIENT_SECRET=<mismo valor que KEYCLOAK_M3_CLIENT_SECRET>
TEST_USER=operador.m3
TEST_PASSWORD=<mismo valor que M3_OPERADOR_PASSWORD>
# M5: completar con la cuenta de servicio y el Keycloak compartido
M5_KEYCLOAK_URL=<URL del Keycloak compartido>
M5_KEYCLOAK_REALM=ds-2026-realm
M5_CLIENT_ID=grupo-02
M5_CLIENT_SECRET=<secreto de servicio, fuera del repo>
M5_AUDIENCE=grupo-13
M5_API_URL=<URL de M5>
M5_RESPUESTA_HABILITADA=false
M6_API_URL=<URL de M6>
M6_AUDIENCE=<audiencia confirmada por M6>
```

Para autenticar al conductor contra el realm compartido `ds-2026-realm`, cambiá el bloque de login:

```env
KEYCLOAK_URL=<URL del Keycloak compartido>
KEYCLOAK_PUBLIC_URL=<URL pública del Keycloak compartido>
KEYCLOAK_ISSUER=<URL pública del Keycloak compartido>/realms/ds-2026-realm
KEYCLOAK_JWKS_URL=<URL del Keycloak compartido>/realms/ds-2026-realm/protocol/openid-connect/certs
KEYCLOAK_REALM=ds-2026-realm
KEYCLOAK_CLIENT_ID=m3-desarrollo
KEYCLOAK_CLIENT_SECRET=
```

> `KEYCLOAK_ISSUER` y `KEYCLOAK_REALM` deben corresponder al mismo realm. Si se
> dejan vacíos, el BFF deriva el issuer de `KEYCLOAK_PUBLIC_URL` y el JWKS de
> `KEYCLOAK_URL`.

> `m3-desarrollo` es el cliente público de password grant que usa este BFF **solo para desarrollo**. ROPC está desaconsejado en OAuth 2.1 y un cliente público permite probar contraseñas contra el token endpoint sin pasar por el BFF (#163.8). Para producción hace falta un cliente confidencial del BFF o migrar a Authorization Code + PKCE. `m3-front` es el cliente público de Authorization Code + PKCE S256; no se configura para este login ni se mezcla con el flujo password. El flujo PKCE no se implementó en esta rama.

> Si el frontend corre en Docker y Keycloak/M5/M6 en el host, usá `http://host.docker.internal:<puerto>` en las URLs, no `localhost`.

> **Bloqueo conocido:** el backend actual de M3 valida roles en minúsculas (`conductor`, `operador`, `servicio`) y no acepta `CONDUCTOR`/`SERVICIO` del realm compartido. Por eso el login compartido funciona, pero las llamadas reales a la API de M3 quedan bloqueadas hasta que el backend adapte esos roles. El stack local con `m3` sigue siendo la configuración funcional de M3.

Iniciá el frontend:

```bash
npm run dev
```

Abrí `http://localhost:3000/login`. El formulario envía credenciales al route handler `/api/sesion`; ese handler pide el token a Keycloak y lo guarda en una cookie `httpOnly`. El navegador nunca recibe el token ni secretos de servicio.

### Estado real vs bloqueado

| Integración | Estado | Notas |
|---|---|---|
| M3 estado/ubicación/solicitudes (contrato 3.0.1) | Parcial según backend disponible | La app consume M3 por BFF; no llama M4/M2 desde navegador. |
| M5 responder oferta | **Credencial implementada; escritura tras gate y verificación de pertenencia (T002 pendiente)** | Usa `client_credentials` con `grupo-02`, audiencia `grupo-13` y rol `SERVICIO`. Antes de llamar a M5 lista las ofertas `PENDIENTE` del conductor con su token y exige coincidencia de `oferta_id`/`solicitud_id` (#163.2). La escritura real queda apagada salvo `M5_RESPUESTA_HABILITADA=true` (#163.11). No se validó contra M5 real. |
| M6 ciclo de viaje | **Credencial preparada; autenticación real no validada (T001/T003/T005)** | Toma el token de la sesión, exige rol `CONDUCTOR` + `id_conductor` y valida `iss` + `M6_AUDIENCE` (#163.4); sin `M6_AUDIENCE` falla cerrado. La correlación solicitud→viaje exige coincidencia de `driverId` (#163.3). La finalización usa la última ubicación de M3 (#163.5) y la clave de idempotencia no deriva del cuerpo (#163.6). Sigue pendiente confirmar `sub` ↔ `id_conductor` y un JWT real. |
| M4 consulta estado/ubicación en M3 | **Contrato M4 pendiente de actualizar (T004)** | El flujo confirmado es M4→M3; M4 1.0.0 está desactualizado. La app actualiza M3 y no llama M4. |

## Gates pendientes (no resueltos)

Las decisiones T001-T005 están registradas en `specs/frontend-integraciones-modulos/research.md` y **no se inventan** en código/UI:

- **T001**: correspondencia `sub` ↔ `id_conductor` para M6. La credencial ya sale de la sesión con rol `CONDUCTOR` e `id_conductor`; no se usa `sub` como reemplazo. **La autenticación real de M6 no está validada** hasta confirmar esa correspondencia con un JWT real.
- **T002**: verificación autorizada de que la oferta pertenece al conductor antes de correlacionar el viaje. M3 ya se consulta con el token del conductor antes de M5 y la escritura real en M5 está detrás de `M5_RESPUESTA_HABILITADA`; falta confirmar que M5 valida al destinatario cuando el emisor es una cuenta de servicio.
- **T003**: camino autorizado para obtener el `tripId` M6 exacto de la oferta aceptada.
- **T004**: el equipo M4 debe actualizar su contrato 1.0.0 para reflejar que consulta estado/ubicación desde M3.
- **T005**: flujo UI real para `verificationToken` y finalización de M6. El contrato 4.1.0 (`finalLatitude`/`finalLongitude`) sigue pendiente de merge.

## Recorrido de pantallas

| Ruta | Pantalla | Qué hace |
|---|---|---|
| `/` | Listado de conductores | Vista de operador y servicio. Muestra los conductores con su habilitación y los estados de carga, error y lista vacía. El conductor no puede usar esta pantalla (la API le responde 403). |
| `/login` | Iniciar sesión | Pide usuario y contraseña, muestra el error ante credenciales inválidas y redirige a `/estado` al autenticarse. Sin sesión, las pantallas del conductor redirigen acá. |
| `/estado` | Ponerse en línea | Muestra el estado operativo actual y permite pedir `DESCONECTADO`, `CONECTADO` o `DISPONIBLE`. `OCUPADO` no se ofrece. Al quedar `DISPONIBLE`, continúa automáticamente a `/solicitudes`. Si falta habilitación o vehículo activo, muestra el error `CONDUCTOR_NO_HABILITADO` (422). |
| `/solicitudes` | Pedidos entrantes | En modo demo muestra las ofertas pendientes. Solo las `PENDIENTE` muestran cuenta regresiva y botones de aceptar o rechazar; al vencer se deshabilitan. Aceptar abre el viaje de esa oferta; el enlace «cambiá tu estado» vuelve al control para poder pasar a `DESCONECTADO`. Los errores 410 y 409 permanecen visibles. |
| `/viaje` | Viaje en curso | En demo, solo abre una oferta aceptada con viaje correlacionado y simula `aceptado → llegada → en_curso → completado/cancelado`; al completar ofrece calificar al cliente con datos de prueba. No inventa token QR ni distancia. En modo real bloquea el viaje y la calificación mientras no haya confirmación/correlación autorizada con M6. |
| `/ubicacion` | Ubicación actual | Muestra la última latitud, longitud y fecha informadas por el conductor, o «Ubicación desconocida» si la API devuelve campos nulos. |

La lógica de ubicación simulada está en `src/lib/simuladorUbicacion.ts`: genera puntos de un recorrido y, mientras el conductor está `OCUPADO`, envía `latitud` y `longitud` juntas cada 5 segundos a través de `/api/ubicacion`, y se detiene al terminar. El componente `UbicacionActual` muestra la última coordenada y su fecha; si los tres campos vienen en `null`, se muestra «Ubicación desconocida». No hay mapa.

Recorrido sugerido en modo demo:

1. Iniciar sesión en `/login`.
2. Pasar a `DISPONIBLE`; la app abre las solicitudes pendientes.
3. Aceptar una oferta; la app abre el viaje correspondiente y su ubicación.
4. Tocar «Pasajero subió» y luego «Finalizar viaje».
5. Verificar que el conductor vuelve a las solicitudes y queda `DISPONIBLE`.

## Scripts disponibles

```bash
npm run dev     # Servidor de desarrollo en http://localhost:3000
npm run build   # Compilación de producción
npm run lint    # ESLint
npm run test    # Pruebas unitarias con Vitest
```

## Pruebas

La suite usa Vitest con jsdom y Testing Library. Las pruebas cubren cliente de API, sesión, mocks, simulador de ubicación, estados de pantalla, navegación y las pantallas del conductor. Para ejecutarla:

```bash
npm run test
```
