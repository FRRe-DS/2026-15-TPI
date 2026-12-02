# Investigación: cierre de integraciones del frontend de M3

**Fecha**: 2026-11-30

**Actualizado**: 2026-12-01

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
- M6 define JWT de M1 con rol `DRIVER`, llegada, inicio con `verificationToken`, finalización con `distanceKm` y cancelación con motivo. El mecanismo de correlación de T003 se revisó contra M6 v4.0.0.
- M1 es el repositorio compartido de autenticación. M6 admite `CONDUCTOR`/`DRIVER`. La aclaración de Seguridad/Backend de M3 establece que el identificador canónico es `id_conductor`, no `sub`, y que M3 ya lo usa correctamente; la adaptación de M5/M6 sigue pendiente de confirmación externa.
- M5 confirmó la URL local `http://localhost:8000` y, desde Docker hacia el host, `http://host.docker.internal:8000`. Exige audiencia `grupo-13` y `SERVICIO` en `realm_access.roles`; la configuración actual de `grupo-02` es incompatible con esos requisitos. La incompatibilidad se detectó a nivel de configuración, sin validación mediante JWT real.
- M8 genera el QR con un token opaco de un solo uso. La app del conductor envía `verificationToken` a M6; M6 lo valida contra M8. M3 no debe consumir directamente el endpoint de validación de M8.
- `distanceKm` corresponde a la integración M4–M6. M3 no debe calcular ni inventar la distancia; se espera una actualización del contrato M6.
- La recuperación ante fallos del PATCH de estado de M3 es un problema de consistencia entre módulos. No hay una estrategia definitiva aprobada.
- M3 3.0.1 ya documenta que el frontend responde en M5 y que M3 almacena ofertas; el contrato exige las transiciones `OCUPADO` y `DISPONIBLE` desde la app.

Los detalles de rutas, cuerpos y errores están en [contracts/operaciones.md](./contracts/operaciones.md). Los archivos fuente consultados estaban en `~/Downloads`; no se copiaron como contratos canónicos del repo.

## Repositorios M5 compartidos por el equipo

Consultados el 2026-12-01:

- [Grupo 13 M5](https://github.com/FRRe-DS/2026-13-TPI): su README describe una entrega inicial y `Contratos/openapi.yml` v0.1.0, con `PATCH /ofertas/{id_oferta}/respuesta` pensado para respuesta del cliente. Es una interfaz distinta y más antigua que la integración conductor M3→M5.
- [Grupo 4 M5, OpenAPI 1.5.3](https://github.com/FRRe-DS/2026-04-TPI/blob/2483841b2029739efdd455d15f18a5fe839ec45d/docs/openapi-m5-actualizado-v1.5.3.yml): especifica que M3 autenticado envía la respuesta, que M5 verifica la pertenencia del conductor y que devuelve `{repetida}`.
- [Auditoría del contrato vs implementación del Grupo 4](https://github.com/FRRe-DS/2026-04-TPI/blob/2483841b2029739efdd455d15f18a5fe839ec45d/docs/diferencias-openapi-v1.5.3.md) y [router de respuestas](https://github.com/FRRe-DS/2026-04-TPI/blob/2483841b2029739efdd455d15f18a5fe839ec45d/src/respuesta/rutas.js): la auditoría señala una divergencia de autorización. El contrato describe al servicio M3, pero el router exige el scope `m5:offers:respond` (o, en el camino alternativo, rol `CONDUCTOR`) y verifica la identidad contra la oferta. También coexisten rutas/adaptadores con formatos de respuesta distintos.

**Conclusión para T002:** M5 confirmó la URL local y los requisitos de audiencia/rol, pero la configuración actual de `grupo-02` no satisface `aud: grupo-13` ni `SERVICIO` en `realm_access.roles`. La incompatibilidad se detectó a nivel de configuración, sin validación mediante JWT real; no se pudo generar ese JWT porque Keycloak no está disponible. La integración real sigue bloqueada; no se modifica Keycloak ni la configuración de M1.

## Resultado de T001–T005

| Tarea | Evidencia y decisión actual | Qué falta para cerrarla |
|---|---|---|
| T001 — credencial M6 | M1 es el repositorio compartido de autenticación. M6 admite `CONDUCTOR`/`DRIVER`. El identificador canónico es `id_conductor`, no `sub`, y M3 ya lo usa correctamente; la adaptación de M5/M6 sigue pendiente de confirmación externa. El frontend solo tiene la sesión/cookie actual de M3; `api.m6.ts` recibe un token explícito y no resuelve su origen. | Confirmar la adaptación de M5/M6 al identificador canónico y verificar el JWT real antes de usar la credencial desde el BFF. |
| T002 — responder oferta M5 | M5 confirmó `http://localhost:8000` y, desde Docker hacia el host, `http://host.docker.internal:8000`. Exige `aud: grupo-13` y `SERVICIO` en `realm_access.roles`; `grupo-02` no cumple. La incompatibilidad se detectó a nivel de configuración, sin validación mediante JWT real. | Mantener la integración real bloqueada hasta resolver la configuración/credencial y validar la respuesta del conductor. |
| T003 — correlación oferta-viaje | El mecanismo está identificado contractualmente en M6 v4.0.0: listar viajes activos, paginar, consultar el detalle, comparar `requestId` con `solicitud_id` y usar solo la coincidencia exacta, contemplando la demora de M5. No está validado en integración. | Validar el mecanismo contra M6/M5 y la autorización real; no seleccionar el primer viaje ni inventar identificadores. |
| T004 — ubicación M4 | La usuaria confirmó que M4 consulta ubicación en backend/base de datos M3; coincide con M3 3.0.1. El OpenAPI M4 1.0.0 está desactualizado porque describe PUT desde M3 a M4. | M4 debe alinear/publicar su contrato. La app sigue enviando ubicación solo a M3. |
| T005 — datos para M6 | M8 genera el QR con un token opaco de un solo uso; la app envía `verificationToken` a M6 y M6 lo valida contra M8. M3 no debe consumir directamente el endpoint de validación de M8. `distanceKm` corresponde a la integración M4–M6; M3 no debe calcular ni inventar la distancia. Falta definir la modalidad de lectura del QR y se espera una actualización del contrato M6. | Definir y validar la lectura del QR y la integración M4–M6 para `distanceKm` antes de habilitar M6 en modo real. |

## Mecanismo de correlación T003 (M6 v4.0.0)

El contrato M6 v4.0.0 permite resolver la oferta aceptada contra un viaje con este flujo:

1. Consultar `GET /api/v1/trips` con los estados activos `PENDING_ARRIVAL`, `DRIVER_ARRIVED` e `IN_PROGRESS`.
2. Contemplar la paginación de la respuesta.
3. Obtener el detalle de cada viaje candidato mediante `GET /api/v1/trips/{tripId}`.
4. Comparar `requestId` con el `solicitud_id` de la oferta aceptada.
5. Usar exclusivamente el `tripId` que corresponda a esa coincidencia exacta.
6. Contemplar que M5 puede demorar la creación del viaje.

Este mecanismo está **identificado contractualmente**, no validado todavía contra una integración real. No se debe seleccionar arbitrariamente el primer viaje ni inventar identificadores. La correlación de T018 puede cubrirse con tests unitarios del cliente, pero el flujo real no debe habilitarse hasta validar la integración.

## Decisiones de Lucas sobre finalización y distancia (2026-12-01)

**Confirmado por Lucas:**

- Al finalizar el viaje, la app del conductor informará únicamente la última latitud y longitud.
- M6 será responsable de resolver la distancia del viaje.
- La app no debe calcular `distanceKm` con Haversine ni solicitar kilómetros manualmente.
- La cancelación no requiere distancia según el contrato revisado.

**Pendiente de actualización contractual:**

- El payload de finalización de M6 todavía no tiene un contrato actualizado que refleje estas decisiones. Hasta recibirlo, no se modifica `DatosFinalizacionM6` ni se habilita el cierre real del viaje.
- T005 sigue abierto: falta definir y validar la lectura del QR y la integración M4–M6 para que M6 resuelva la distancia. La app no debe inventar ni enviar `distanceKm`.

## Avance de T017/T018-B (2026-12-01)

- El cliente `api.m6.ts` queda marcado como server-only, exige un token DRIVER explícito, usa `cache: "no-store"` para lecturas de correlación y conserva `Idempotency-Key` estable por viaje/acción, `If-Match` cuando hay versión y errores `application/problem+json`.
- La resolución de la credencial M6 está aislada en `credencialM6.ts` y sigue bloqueada con `501 / M6_NO_CONECTADO` porque T001 no autorizó una fuente de JWT DRIVER. No se reutiliza la sesión M3 ni se leen credenciales inventadas.
- La pantalla de viaje ya no usa `GET /conductores/{id_conductor}/solicitudes` con estado `ACEPTADO` como prueba de aceptación: M3 3.0.1 no registra la respuesta de la oferta. La aceptación se consulta con `verificarOfertaAceptadaM5`, aislada server-side, que hoy corta con `501 / ACEPTACION_NO_VERIFICABLE` porque T002 y un camino autorizado de lectura/confirmación en M5 siguen pendientes.
- La URL `/viaje?oferta=...` solo actúa como selector; no se elige la primera oferta ni se usa `id_viaje` de M3. La pantalla exige la oferta en la URL, verifica que la aceptación devuelta corresponda a esa oferta y al `id_conductor` de la sesión, y recién entonces usa su `solicitud_id` para la correlación exacta de M6. La navegación desde solicitudes conserva el query y una recarga mantiene la misma correlación.
- Si falta la oferta, T002 impide verificar la aceptación, M5 no devuelve una aceptación, la aceptación no coincide con la oferta/conductor o no hay coincidencia exacta en M6, la pantalla muestra un bloqueo visible sin inventar datos.
- El modo demo conserva su recorrido simulado. T017, T018 y T019 no se marcan completas: la correlación real y las transiciones M6 requieren validación en integración.

## Aclaraciones de Seguridad y Backend de M3 (2026-12-01)

- El identificador canónico es `id_conductor`, no `sub`. M3 ya utiliza correctamente `id_conductor`; la adaptación de M5/M6 para alinear el claim sigue pendiente de confirmación externa.
- `distanceKm` corresponde a la integración M4–M6. M3 no debe calcular ni inventar la distancia; se espera una actualización del contrato M6.
- La recuperación ante fallos del PATCH de estado es un problema de consistencia entre módulos. No hay una estrategia definitiva aprobada.
- La incompatibilidad de `grupo-02` con M5 se detectó a nivel de configuración, sin validación mediante un JWT real.

## Decisiones para el diseño

1. Todas las credenciales se mantienen server-side; Next actúa como BFF y valida sesión/pertenencia antes de una llamada a M5.
2. El navegador informa estado y ubicación a M3; M4 los consulta en M3 según el flujo confirmado por el equipo y M3 3.0.1. No se invoca M4 desde el navegador ni se presupone un push M3→M4.
3. M2 no es un destino directo de la app; el perfil/calificación se consume por M3.
4. No se inicia trabajo real de M6 hasta acordar la credencial M1.
5. No se abre un viaje con un ID arbitrario ni con “el más reciente”: solo se usa un `tripId` cuyo `requestId` coincida exactamente con el `solicitud_id` de la oferta aceptada, según el mecanismo de T003.
6. La UI web necesita definir entrada de QR y fuente de distancia antes de poder cumplir las operaciones M6 en modo real.

## No resuelto

Quedan pendientes de validación efectiva: confirmar la adaptación de M5/M6 al identificador canónico `id_conductor` y verificar el JWT real (T001); validar la configuración de `grupo-02` con un JWT real para M5 (T002) y habilitar una verificación autorizada de que la oferta fue aceptada por el conductor autenticado; validar en integración la correlación `requestId`/`solicitud_id` de M6 v4.0.0 (T003); y definir la lectura del QR y la integración M4–M6 para `distanceKm`, sin que M3 calcule la distancia (T005). Tampoco hay una estrategia aprobada para la recuperación ante fallos del PATCH de estado. La dirección M4→M3 está aclarada por el equipo; queda pendiente que el equipo M4 actualice el OpenAPI 1.0.0 desactualizado para que refleje ese flujo. No se propone contactar a M1 como equipo ni modificar su configuración. No publicar una pregunta en un issue sin decisión del usuario.

## Validación integrada del frontend

**Fecha**: 2026-12-01

En el checkout principal, luego de integrar los cambios locales de pruebas, mocks y clientes HTTP, la validación registrada previamente fue:

- `cd frontend && npm test`: 32 archivos y 309 pruebas pasaron.
- `cd frontend && npm run lint`: pasó sin errores.
- `cd frontend && npm run build`: compilación, verificación TypeScript y generación de páginas pasaron.
- `git diff --check`: sin errores de whitespace.

**Revalidación actual (2026-12-01):** la primera ejecución de `npm run build` se bloqueó porque Next.js 16.4.2 estaba afectado por una vulnerabilidad conocida. Se actualizó Next.js y `eslint-config-next` a 16.4.6; luego `npm test` pasó (32 archivos, 322 pruebas), `npm run lint` pasó, `npm run build` pasó y `npx next --version` confirmó 16.4.6. La configuración de Next habilita `experimental.agentUpgrade: "security"`. La instalación reportó 8 advisories en total (7 moderados, 1 crítico); no se aplicaron otras actualizaciones fuera de Next.js y su configuración ESLint.

La simulación T014/T016/T020 cubre las pantallas y transiciones del viaje, pero no ejecuta M6 real. El formulario de calificación también funciona solo en demo; la acción real M3 está protegida hasta que M6 confirme el cierre. Se agregó una prueba de resultado serializable para el fallo M3 posterior a la aceptación M5, como avance parcial de T015; T015 sigue abierta para los errores de M5/M6 y el cierre confirmado por M6. No se ejecutaron pruebas contra servicios reales ni se usaron credenciales: siguen pendientes el token M6, la autorización M5, la correlación exacta de viaje, el flujo real de QR/distancia y la evidencia M4 (T001–T005/T028). T009, T011, T015, T017–T019, T021 y T033 siguen incompletas o bloqueadas; el OpenAPI M4 debe alinearse con el flujo confirmado M4→M3. Las pruebas verdes no certifican integraciones reales.
