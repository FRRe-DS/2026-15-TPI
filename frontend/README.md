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
| `KEYCLOAK_URL` | URL de Keycloak. Por defecto `http://localhost:8081`. |
| `KEYCLOAK_REALM` | Realm de Keycloak. Por defecto `m3`. |
| `KEYCLOAK_CLIENT_ID` | Cliente confidencial de la API. Por defecto `m3-api`. |
| `KEYCLOAK_CLIENT_SECRET` | Secreto del cliente `m3-api`. |
| `TEST_USER` / `TEST_PASSWORD` | Usuario de servicio u operador que usa el listado de conductores (`GET /conductores`). No es el login del conductor. |
| `M5_API_URL` | **Server-only (BFF).** URL base de M5 para responder ofertas. **Bloqueado para producción** hasta T002. |
| `M6_API_URL` | **Server-only (BFF).** URL base de M6 para ciclo de vida de viajes. **Bloqueado para producción** hasta T001/T003/T005. |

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

Configurá `.env.local` para apuntar a esos servicios (valores server-only, sin `NEXT_PUBLIC_*`):

```env
USE_MOCK=false
API_URL=http://localhost:8080/api/v1
KEYCLOAK_URL=http://localhost:8081
KEYCLOAK_REALM=m3
KEYCLOAK_CLIENT_ID=m3-api
KEYCLOAK_CLIENT_SECRET=<mismo valor que KEYCLOAK_M3_CLIENT_SECRET>
TEST_USER=operador.m3
TEST_PASSWORD=<mismo valor que M3_OPERADOR_PASSWORD>
# M5/M6: dejar vacío/placeholders mientras T001-T005 sigan abiertos
M5_API_URL=
M6_API_URL=
```

Iniciá el frontend:

```bash
npm run dev
```

Abrí `http://localhost:3000/login`. El formulario envía credenciales al route handler `/api/sesion`; ese handler pide el token a Keycloak y lo guarda en una cookie `httpOnly`. El navegador nunca recibe el token ni secretos de servicio.

### Estado real vs bloqueado

| Integración | Estado | Notas |
|---|---|---|
| M3 estado/ubicación/solicitudes (contrato 3.0.1) | Parcial según backend disponible | La app consume M3 por BFF; no llama M4/M2 desde navegador. |
| M5 responder oferta | **Bloqueado (T002)** | El conductor responde; falta confirmar ruta/credencial desplegada y verificación de pertenencia con M5. |
| M6 ciclo de viaje | **Bloqueado (T001, T003, T005)** | Requiere token M1 `DRIVER` aprobado, correlación oferta→tripId exacta, y flujo real de `verificationToken`/`distanceKm`. |
| M4 consulta estado/ubicación en M3 | **Contrato M4 pendiente de actualizar (T004)** | El flujo confirmado es M4→M3; M4 1.0.0 está desactualizado. La app actualiza M3 y no llama M4. |

## Gates pendientes (no resueltos)

Las decisiones T001-T005 están registradas en `specs/frontend-integraciones-modulos/research.md` y **no se inventan** en código/UI:

- **T001**: emisor, audience, claims y fuente server-side del token M6 `DRIVER`.
- **T002**: ruta y credencial/rol/scope de M5 para la respuesta del conductor, más verificación de que la oferta le pertenece.
- **T003**: camino autorizado para obtener el `tripId` M6 exacto de la oferta aceptada.
- **T004**: el equipo M4 debe actualizar su contrato 1.0.0 para reflejar que consulta estado/ubicación desde M3.
- **T005**: flujo UI real para `verificationToken` y `distanceKm` (no usar valores demo como reales).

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
