# Investigación: cierre de integraciones del frontend de M3

**Fecha**: 2026-11-30

## Estado del repositorio y Spec Kit

- La app actual está en `frontend/`; usa Next.js, sesión de conductor en servidor, cliente M3, `USE_MOCK` y Vitest.
- La PR #143 contiene el flujo de demo login → disponible → oferta → viaje y ubicación; esto valida UX simulada, no el contrato real de M5/M6.
- `docs/contract/openapi.yaml` en el checkout es M3 3.0.1. Las tareas T733–T740 de Iteración 2 esperan una API anterior y nombran `POST /solicitudes/{id}`, que ya no existe.
- Spec Kit CLI `specify-cli` 1.4.5 está instalado con `uv tool` (Python 3.11.18); el repositorio se inicializó con la integración Copilot y scripts Bash.
- `.specify/` y `.github/skills/speckit-*` contienen el scaffolding y los comandos locales del proyecto. La constitución de Spec Kit refleja `docs/constitucion.md` sin enmendarla.
- Se generaron las tareas desde `specs/frontend-integraciones-modulos/` fijando `SPECIFY_FEATURE_DIRECTORY`, porque la rama actual corresponde a la PR de demo anterior y no al nombre de esta funcionalidad.

## Evidencia de contratos

- M3 3.0.1 indica que M4 consulta mediante GET el estado y la ubicación de M3 con rol `servicio`. El conductor/app actualiza M3 mediante PATCH; M3 genera la fecha de actualización. La aclaración del equipo confirma que M4 obtiene esos datos desde el backend/base de datos de M3; por lo tanto, el OpenAPI M4 1.0.0, que describe PUT de M3 hacia M4 con timestamp UTC y TTL de 30 s, está desactualizado y debe alinearse.
- M5 Grupo 4 1.5.3 define `POST /ofertas/{oferta_id}/responder`, documentado como enviado por M3 autenticado, con `solicitud_id`, `oferta_id`, `conductor_id` y `respuesta`; la respuesta exitosa es `{repetida}` y M5 valida que el conductor corresponda a la oferta. La usuaria confirma que el conductor es quien responde para aceptar el viaje. Queda por alinear la identidad/ruta técnica con el contrato y el despliegue. El `tripId` se expone en lectura de solicitud para roles distintos del conductor según la descripción actual.
- M6 1.0.0 define JWT de M1 con rol `DRIVER`, llegada, inicio con `verificationToken`, finalización con `distanceKm` y cancelación con motivo.
- M3 3.0.1 ya documenta que el frontend responde en M5 y que M3 almacena ofertas; el contrato exige las transiciones `OCUPADO` y `DISPONIBLE` desde la app.

Los detalles de rutas, cuerpos y errores están en [contracts/operaciones.md](./contracts/operaciones.md). Los archivos fuente consultados estaban en `~/Downloads`; no se copiaron como contratos canónicos del repo.

## Repositorios M5 compartidos por el equipo

Consultados el 2026-12-01:

- [Grupo 13 M5](https://github.com/FRRe-DS/2026-13-TPI): su README describe una entrega inicial y `Contratos/openapi.yml` v0.1.0, con `PATCH /ofertas/{id_oferta}/respuesta` pensado para respuesta del cliente. Es una interfaz distinta y más antigua que la integración conductor M3→M5.
- [Grupo 4 M5, OpenAPI 1.5.3](https://github.com/FRRe-DS/2026-04-TPI/blob/2483841b2029739efdd455d15f18a5fe839ec45d/docs/openapi-m5-actualizado-v1.5.3.yml): especifica que M3 autenticado envía la respuesta, que M5 verifica la pertenencia del conductor y que devuelve `{repetida}`.
- [Auditoría del contrato vs implementación del Grupo 4](https://github.com/FRRe-DS/2026-04-TPI/blob/2483841b2029739efdd455d15f18a5fe839ec45d/docs/diferencias-openapi-v1.5.3.md) y [router de respuestas](https://github.com/FRRe-DS/2026-04-TPI/blob/2483841b2029739efdd455d15f18a5fe839ec45d/src/respuesta/rutas.js): la auditoría señala una divergencia de autorización. El contrato describe al servicio M3, pero el router exige el scope `m5:offers:respond` (o, en el camino alternativo, rol `CONDUCTOR`) y verifica la identidad contra la oferta. También coexisten rutas/adaptadores con formatos de respuesta distintos.

**Conclusión para T002:** está confirmado por la usuaria que el conductor responde a M5. El OpenAPI 1.5.3, el router publicado y sus adaptadores no coinciden completamente sobre caller, ruta y autorización. Falta que M5 confirme endpoint desplegado, token/rol o scope y cómo se vincula la sesión del conductor con la oferta; no implementar hasta resolverlo.

## Resultado de T001–T005

| Tarea | Evidencia y decisión actual | Qué falta para cerrarla |
|---|---|---|
| T001 — credencial M6 | M6 requiere JWT de M1 con rol `DRIVER`. El frontend solo tiene la sesión/cookie actual de M3; `api.m6.ts` recibe un token explícito y no resuelve su origen. | M1/M6 deben confirmar issuer, audience, claims y el flujo server-side para obtener/renovar ese token. |
| T002 — responder oferta M5 | La usuaria confirmó que el conductor responde. El OpenAPI M5 Grupo 4 1.5.3 describe M3 autenticado; el repo también registra diferencias de ruta/scope/rol entre contrato y router. | M5 debe confirmar ruta desplegada, credencial/rol/scope y verificación de pertenencia. |
| T003 — correlación oferta-viaje | La respuesta M5 solo devuelve `{repetida}`; su GET de solicitud no lista al conductor como rol permitido y `TripSummary` de M6 no incluye `requestId`. No hay correlación exacta autorizada en la evidencia revisada. | M5/M6 deben exponer o aprobar una consulta que vincule la oferta aceptada con un único `tripId` para el conductor. |
| T004 — ubicación M4 | La usuaria confirmó que M4 consulta ubicación en backend/base de datos M3; coincide con M3 3.0.1. El OpenAPI M4 1.0.0 está desactualizado porque describe PUT desde M3 a M4. | M4 debe alinear/publicar su contrato. La app sigue enviando ubicación solo a M3. |
| T005 — datos para M6 | M6 exige `verificationToken` al iniciar y `distanceKm` al completar. No existe en la app real un flujo que obtenga esos datos; los mocks no sirven como valores de producción. | M6/equipo de producto debe definir cómo se obtiene/verifica el QR y cómo se registra la distancia en la app web. |

## Decisiones para el diseño

1. Todas las credenciales se mantienen server-side; Next actúa como BFF y valida sesión/pertenencia antes de una llamada a M5.
2. El navegador informa estado y ubicación a M3; M4 los consulta en M3 según el flujo confirmado por el equipo y M3 3.0.1. No se invoca M4 desde el navegador ni se presupone un push M3→M4.
3. M2 no es un destino directo de la app; el perfil/calificación se consume por M3.
4. No se inicia trabajo real de M6 hasta acordar la credencial M1.
5. No se abre un viaje con un ID arbitrario ni con “el más reciente” cuando no puede demostrarse la relación con la oferta aceptada.
6. La UI web necesita definir entrada de QR y fuente de distancia antes de poder cumplir las operaciones M6 en modo real.

## No resuelto

Solicitar confirmación de M1/M3/M5/M6 sobre identidad, permiso de respuesta, correlación de viaje y datos para M6. La dirección M4→M3 está aclarada por el equipo; queda pendiente que el equipo M4 actualice el OpenAPI 1.0.0 desactualizado para que refleje ese flujo. El usuario indicó que Brisa sugirió consultar a Santi; el repositorio permite identificar al colaborador GitHub `SantDella`, pero no se dispone de una conversación/app-session asociada para enviarle una pregunta privada. No publicar una pregunta en un issue sin decisión del usuario.

## Validación integrada del frontend

**Fecha**: 2026-12-01

En el checkout principal, luego de integrar los cambios locales de pruebas, mocks y clientes HTTP, la validación registrada previamente fue:

- `cd frontend && npm test`: 32 archivos y 309 pruebas pasaron.
- `cd frontend && npm run lint`: pasó sin errores.
- `cd frontend && npm run build`: compilación, verificación TypeScript y generación de páginas pasaron.
- `git diff --check`: sin errores de whitespace.

**Revalidación actual (2026-12-01):** la primera ejecución de `npm run build` se bloqueó porque Next.js 16.4.2 estaba afectado por una vulnerabilidad conocida. Se actualizó Next.js y `eslint-config-next` a 16.4.6; luego `npm test` pasó (32 archivos, 322 pruebas), `npm run lint` pasó, `npm run build` pasó y `npx next --version` confirmó 16.4.6. La configuración de Next habilita `experimental.agentUpgrade: "security"`. La instalación reportó 8 advisories en total (7 moderados, 1 crítico); no se aplicaron otras actualizaciones fuera de Next.js y su configuración ESLint.

La simulación T014/T016/T020 cubre las pantallas y transiciones del viaje, pero no ejecuta M6 real. El formulario de calificación también funciona solo en demo; la acción real M3 está protegida hasta que M6 confirme el cierre. Se agregó una prueba de resultado serializable para el fallo M3 posterior a la aceptación M5, como avance parcial de T015; T015 sigue abierta para los errores de M5/M6 y el cierre confirmado por M6. No se ejecutaron pruebas contra servicios reales ni se usaron credenciales: siguen pendientes el token M6, la autorización M5, la correlación exacta de viaje, el flujo real de QR/distancia y la evidencia M4 (T001–T005/T028). T009, T011, T015, T017–T019, T021 y T033 siguen incompletas o bloqueadas; el OpenAPI M4 debe alinearse con el flujo confirmado M4→M3. Las pruebas verdes no certifican integraciones reales.
