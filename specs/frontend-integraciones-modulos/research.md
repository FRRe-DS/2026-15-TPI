# Investigación: cierre de integraciones del frontend de M3

**Fecha**: 2026-11-30

**Actualizado**: 2026-12-02

## Actualización #167 (decisiones vigentes)

Las decisiones de identidad cerradas con M1 están en
[`../iteracion2-seguridad/identidad-m5-m6.md`](../iteracion2-seguridad/identidad-m5-m6.md).
Resumen: M1 PR #9 alineó `sub == id_conductor` para `conductor.m3` y agregó el
cliente confidencial `m3-bff`; el BFF compartido usa `m3-bff` y su secreto;
`M6_AUDIENCE=m3-bff`; la credencial de M5 usa `grupo-15` con `aud=grupo-13` y rol
`SERVICIO`. Las menciones posteriores a `m3-desarrollo`, `grupo-02` o al bloqueo
total de roles en mayúsculas reflejan el estado previo a #167; el backend ya
normaliza `CONDUCTOR`/`OPERADOR` y mantiene `SERVICIO` sin mapear al servicio
local.

## Estado del repositorio y Spec Kit

- La app actual está en `frontend/`; usa Next.js, sesión de conductor en servidor, cliente M3, `USE_MOCK` y Vitest.
- La PR #143 contiene el flujo de demo login → disponible → oferta → viaje y ubicación; esto valida UX simulada, no el contrato real de M5/M6.
- `docs/contract/openapi.yaml` en el checkout es M3 3.0.1. Las tareas T733–T740 de Iteración 2 esperan una API anterior y nombran `POST /solicitudes/{id}`, que ya no existe.
- Spec Kit CLI `specify-cli` 1.4.5 está instalado con `uv tool` (Python 3.11.18); el repositorio se inicializó con la integración Copilot y scripts Bash.
- `.specify/` y `.github/skills/speckit-*` contienen el scaffolding y los comandos locales del proyecto. La constitución de Spec Kit refleja `docs/constitucion.md` sin enmendarla.
- Se generaron las tareas desde `specs/frontend-integraciones-modulos/` fijando `SPECIFY_FEATURE_DIRECTORY`, porque la rama actual corresponde a la PR de demo anterior y no al nombre de esta funcionalidad.

## Actualización: realm compartido e integraciones habilitadas (2026-12-01)

Lucas confirmó el merge de los cambios del realm compartido en el repositorio forkeado de M1. La configuración revisada es la fuente de verdad para M5/M6:

- La imagen compartida es `ghcr.io/lucasbarbagallo/2026-tpi-m1/keycloak:latest` (Keycloak 23.0.6, H2) y se ejecuta como una única instancia compartida. No se debe administrar una instancia propia para M5/M6.
- El realm es `ds-2026-realm`. Incluye `m3-front` (Authorization Code + PKCE S256, no usado por este login server-side), `m3-desarrollo` (password grant público, usado por el BFF), `m5-token` (audiencia `grupo-13` + roles de realm) y `grupo-02` con `SERVICIO` y `conductores-be`. No se deben mezclar ambos clientes: el login del BFF usa `m3-desarrollo`; `m3-front` queda para un flujo PKCE que no se implementa en esta rama.
- El login del conductor valida `id_conductor` y el rol `CONDUCTOR`. Se acepta también `conductor` para no romper el realm local `m3`.
- M5: el cliente de servicio es `grupo-02`, la audiencia exigida es `grupo-13` y el rol es `SERVICIO` en `realm_access.roles`. El BFF obtiene el token con `client_credentials`, lo cachea, aplica timeout y valida audiencia/rol antes de llamar a M5. La ruta documentada es `POST /api/v1/ofertas/{oferta_id}/responder`.
- M6: la credencial se toma de la sesión del conductor, exige el rol `CONDUCTOR` y el claim canónico `id_conductor`; no se usa `sub` como reemplazo. Hasta la sexta PR la verificación de la oferta aceptada cortaba con `501 / ACEPTACION_NO_VERIFICABLE`; ahora consulta `GET /conductores/{id}/ofertas?estado=aceptada` en M5 con la credencial de servicio, y queda pendiente validar los permisos efectivos (T002). **La autenticación real de M6 no se considera validada** hasta confirmar la correspondencia `sub` ↔ `id_conductor` y validar un JWT real.
- M6 4.1.0: la finalización enviará `finalLatitude` y `finalLongitude` juntas, sin `distanceKm`; M6 calculará distancia y duración. El contrato 4.1.0 todavía está pendiente de merge. El cliente admite la forma 4.0.0 (`distanceKm`) y la 4.1.0 (coordenadas), pero la UI real sigue bloqueada por T003/T005.
- Estrategia elegida: **híbrida por variables**. El Compose local conserva el realm `m3` y la API de M3 funcionando; login, M5 y M6 pueden apuntar al realm compartido con `KEYCLOAK_*` y `M5_KEYCLOAK_*`. No se modifica el backend ni repositorios externos.
- **Bloqueo conocido:** el backend local de M3 valida roles en minúsculas (`conductor`, `operador`, `servicio`) y no acepta los roles en mayúsculas del realm compartido. El login compartido funciona, pero las llamadas reales a la API de M3 quedan bloqueadas hasta que el backend adapte esos roles. No se resuelve desde el frontend.
- No se implementa QR en esta iteración. La app no inventa `verificationToken`, `distanceKm`, credenciales ni endpoints.

## Evidencia de contratos

- M3 3.0.1 indica que M4 consulta mediante GET el estado y la ubicación de M3 con rol `servicio`. El conductor/app actualiza M3 mediante PATCH; M3 genera la fecha de actualización. La aclaración del equipo confirma que M4 obtiene esos datos desde el backend/base de datos de M3; por lo tanto, el OpenAPI M4 1.0.0, que describe PUT de M3 hacia M4 con timestamp UTC y TTL de 30 s, está desactualizado y debe alinearse.
- M5 Grupo 4 1.5.3 define `POST /ofertas/{oferta_id}/responder`, documentado como enviado por M3 autenticado, con `solicitud_id`, `oferta_id`, `conductor_id` y `respuesta`; la respuesta exitosa es `{repetida}` y M5 valida que el conductor corresponda a la oferta. La usuaria confirma que el conductor es quien responde para aceptar el viaje. Queda por alinear la identidad/ruta técnica con el contrato y el despliegue. El `tripId` se expone en lectura de solicitud para roles distintos del conductor según la descripción actual.
- M6 define JWT de M1 con rol `DRIVER`, llegada, inicio con `verificationToken`, finalización con `distanceKm` y cancelación con motivo. El mecanismo de correlación de T003 se revisó contra M6 v4.0.0.
- M1 es el repositorio compartido de autenticación. M6 admite `CONDUCTOR`/`DRIVER`. La aclaración de Seguridad/Backend de M3 establece que el identificador canónico es `id_conductor`, no `sub`, y que M3 ya lo usa correctamente. M5 ya quedó alineado con `grupo-02`, `grupo-13` y `SERVICIO`; la adaptación de M6 al identificador canónico sigue pendiente de confirmación externa.
- M5 confirmó la URL local `http://localhost:8000` y, desde Docker hacia el host, `http://host.docker.internal:8000`. Exige audiencia `grupo-13` y `SERVICIO` en `realm_access.roles`. El realm compartido ya configura `grupo-02` con `SERVICIO` y el scope `m5-token` agrega la audiencia `grupo-13`; la credencial server-side quedó implementada. La verificación autorizada de pertenencia de la oferta sigue pendiente (T002).
- M8 genera el QR con un token opaco de un solo uso. La app del conductor envía `verificationToken` a M6; M6 lo valida contra M8. M3 no debe consumir directamente el endpoint de validación de M8. El QR no se implementa en esta iteración.
- `distanceKm` corresponde a la integración M4–M6. M3 no debe calcular ni inventar la distancia. El contrato M6 4.1.0 permitirá enviar `finalLatitude`/`finalLongitude` y dejar que M6 calcule distancia y duración; el merge sigue pendiente.
- La recuperación ante fallos del PATCH de estado de M3 es un problema de consistencia entre módulos. No hay una estrategia definitiva aprobada.
- M3 3.0.1 ya documenta que el frontend responde en M5 y que M3 almacena ofertas; el contrato exige las transiciones `OCUPADO` y `DISPONIBLE` desde la app.

Los detalles de rutas, cuerpos y errores están en [contracts/operaciones.md](./contracts/operaciones.md). Los archivos fuente consultados estaban en `~/Downloads`; no se copiaron como contratos canónicos del repo.

## Repositorios M5 compartidos por el equipo

Consultados el 2026-12-01:

- [Grupo 13 M5](https://github.com/FRRe-DS/2026-13-TPI): su README describe una entrega inicial y `Contratos/openapi.yml` v0.1.0, con `PATCH /ofertas/{id_oferta}/respuesta` pensado para respuesta del cliente. Es una interfaz distinta y más antigua que la integración conductor M3→M5.
- [Grupo 4 M5, OpenAPI 1.5.3](https://github.com/FRRe-DS/2026-04-TPI/blob/2483841b2029739efdd455d15f18a5fe839ec45d/docs/openapi-m5-actualizado-v1.5.3.yml): especifica que M3 autenticado envía la respuesta, que M5 verifica la pertenencia del conductor y que devuelve `{repetida}`.
- [Auditoría del contrato vs implementación del Grupo 4](https://github.com/FRRe-DS/2026-04-TPI/blob/2483841b2029739efdd455d15f18a5fe839ec45d/docs/diferencias-openapi-v1.5.3.md) y [router de respuestas](https://github.com/FRRe-DS/2026-04-TPI/blob/2483841b2029739efdd455d15f18a5fe839ec45d/src/respuesta/rutas.js): la auditoría señala una divergencia de autorización. El contrato describe al servicio M3, pero el router exige el scope `m5:offers:respond` (o, en el camino alternativo, rol `CONDUCTOR`) y verifica la identidad contra la oferta. También coexisten rutas/adaptadores con formatos de respuesta distintos.

**Conclusión para T002:** M5 confirmó la URL local y los requisitos de audiencia/rol. El realm compartido `ds-2026-realm` ya tiene `grupo-02` con `SERVICIO` y el scope `m5-token` con audiencia `grupo-13`; el BFF obtiene esa credencial con `client_credentials` y valida ambos claims. La respuesta a M5 queda habilitada. Lo que sigue bloqueado es la verificación autorizada de que la oferta pertenece al conductor, porque no hay un camino de lectura/confirmación aprobado en M5. No se modifica Keycloak ni la configuración de M1.

## Resultado de T001–T005

| Tarea | Evidencia y decisión actual | Qué falta para cerrarla |
|---|---|---|
| T001 — credencial M6 | M1 es el repositorio compartido de autenticación. M6 admite `CONDUCTOR`/`DRIVER`. El identificador canónico es `id_conductor`, no `sub`, y M3 ya lo usa correctamente. El frontend tomó la credencial de la sesión y exige `CONDUCTOR` + `id_conductor`; no usa `sub`. | Confirmar la adaptación de M6 al identificador canónico y validar el JWT real antes de habilitar el flujo de viaje. |
| T002 — responder oferta M5 | M5 confirmó `http://localhost:8000` y, desde Docker hacia el host, `http://host.docker.internal:8000`. Exige `aud: grupo-13` y `SERVICIO` en `realm_access.roles`; el realm compartido ya configura `grupo-02` con ambos. La credencial server-side quedó implementada. | Falta la verificación autorizada de que la oferta pertenece al conductor autenticado antes de correlacionar el viaje. |
| T003 — correlación oferta-viaje | El mecanismo está identificado contractualmente en M6 v4.0.0: listar viajes activos, paginar, consultar el detalle, comparar `requestId` con `solicitud_id` y usar solo la coincidencia exacta, contemplando la demora de M5. No está validado en integración. | Validar el mecanismo contra M6/M5 y la autorización real; no seleccionar el primer viaje ni inventar identificadores. |
| T004 — ubicación M4 | La usuaria confirmó que M4 consulta ubicación en backend/base de datos M3; coincide con M3 3.0.1. El OpenAPI M4 1.0.0 está desactualizado porque describe PUT desde M3 a M4. | M4 debe alinear/publicar su contrato. La app sigue enviando ubicación solo a M3. |
| T005 — datos para M6 | M8 genera el QR con un token opaco de un solo uso; la app envía `verificationToken` a M6 y M6 lo valida contra M8. M3 no debe consumir directamente el endpoint de validación de M8. Para la finalización, M6 4.1.0 recibirá `finalLatitude`/`finalLongitude` y calculará distancia/duración; el contrato sigue pendiente de merge. | Definir y validar la lectura del QR y el flujo de finalización cuando el contrato 4.1.0 esté disponible. |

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

- El contrato M6 4.1.0, que refleja estas decisiones, todavía está pendiente de merge. El cliente ya admite la forma `finalLatitude`/`finalLongitude` y mantiene la forma 4.0.0 `distanceKm` para no romper el contrato vigente; la UI de cierre real sigue bloqueada.
- T005 sigue abierto: falta definir y validar la lectura del QR. La app no debe inventar ni enviar `distanceKm` cuando use el contrato 4.1.0.

## Avance de T017/T018-B (2026-12-01)

- El cliente `api.m6.ts` queda marcado como server-only, exige el token del conductor con rol `CONDUCTOR` y claim `id_conductor`, usa `cache: "no-store"` para lecturas de correlación y conserva `Idempotency-Key` estable por viaje/acción, `If-Match` cuando hay versión y errores `application/problem+json`.
- La resolución de la credencial M6 está aislada en `credencialM6.ts`. Reutiliza el token de la sesión solo si tiene el rol `CONDUCTOR` y el claim `id_conductor`; no usa `sub`. La verificación de aceptación cortaba con `501 / ACEPTACION_NO_VERIFICABLE` hasta la sexta PR; ahora se consulta en M5 con la credencial de servicio, y los permisos efectivos siguen pendientes de T002.
- La pantalla de viaje ya no usa `GET /conductores/{id_conductor}/solicitudes` con estado `ACEPTADO` como prueba de aceptación: M3 3.0.1 no registra la respuesta de la oferta. La aceptación se consulta con `verificarOfertaAceptadaM5`, aislada server-side, que hasta la sexta PR cortaba con `501 / ACEPTACION_NO_VERIFICABLE` y hoy consulta la aceptación en M5 con la credencial de servicio; los permisos efectivos siguen pendientes de T002.
- La URL `/viaje?oferta=...` solo actúa como selector; no se elige la primera oferta ni se usa `id_viaje` de M3. La pantalla exige la oferta en la URL, verifica que la aceptación devuelta corresponda a esa oferta y al `id_conductor` de la sesión, y recién entonces usa su `solicitud_id` para la correlación exacta de M6. La navegación desde solicitudes conserva el query y una recarga mantiene la misma correlación.
- Si falta la oferta, T002 impide verificar la aceptación, M5 no devuelve una aceptación, la aceptación no coincide con la oferta/conductor o no hay coincidencia exacta en M6, la pantalla muestra un bloqueo visible sin inventar datos.
- El modo demo conserva su recorrido simulado. T017, T018 y T019 no se marcan completas: la correlación real y las transiciones M6 requieren validación en integración.

## Aclaraciones de Seguridad y Backend de M3 (2026-12-01)

- El identificador canónico es `id_conductor`, no `sub`. M3 ya utiliza correctamente `id_conductor`; la adaptación de M6 para alinear el claim sigue pendiente de confirmación externa. M5 ya usa `grupo-02` con audiencia `grupo-13` y rol `SERVICIO`.
- `distanceKm` corresponde a la integración M4–M6. M3 no debe calcular ni inventar la distancia; se espera una actualización del contrato M6.
- La recuperación ante fallos del PATCH de estado es un problema de consistencia entre módulos. No hay una estrategia definitiva aprobada.
- El realm compartido ya configura `grupo-02` con `SERVICIO` y el scope `m5-token` con audiencia `grupo-13`. La credencial server-side se implementó; falta validar la respuesta real y la verificación de pertenencia de la oferta.

## Decisiones para el diseño

1. Todas las credenciales se mantienen server-side; Next actúa como BFF y valida sesión/pertenencia antes de una llamada a M5.
2. El navegador informa estado y ubicación a M3; M4 los consulta en M3 según el flujo confirmado por el equipo y M3 3.0.1. No se invoca M4 desde el navegador ni se presupone un push M3→M4.
3. M2 no es un destino directo de la app; el perfil/calificación se consume por M3.
4. La credencial M6 sale de la sesión del conductor y exige `CONDUCTOR` + `id_conductor`; el flujo real de viaje sigue bloqueado por T003/T005 y la forma 4.1.0 pendiente de merge.
5. No se abre un viaje con un ID arbitrario ni con “el más reciente”: solo se usa un `tripId` cuyo `requestId` coincida exactamente con el `solicitud_id` de la oferta aceptada, según el mecanismo de T003.
6. La UI web necesita definir la entrada de QR y el flujo de finalización del contrato M6 4.1.0 antes de poder cumplir las operaciones M6 en modo real.

## No resuelto

Quedan pendientes de validación efectiva: confirmar la adaptación de M6 al identificador canónico `id_conductor` y validar el JWT real (T001); la verificación autorizada de que la oferta fue aceptada por el conductor autenticado (T002), aunque la credencial de servicio M5 ya está implementada; validar en integración la correlación `requestId`/`solicitud_id` de M6 v4.0.0 (T003); y definir la lectura del QR y el flujo de finalización cuando el contrato M6 4.1.0 esté mergeado (T005). El backend local de M3 aún no acepta los roles en mayúsculas del realm compartido, por lo que el login compartido no puede completar llamadas reales a la API M3 hasta que el backend se adapte; no se modifica el backend desde esta rama. Tampoco hay una estrategia aprobada para la recuperación ante fallos del PATCH de estado. La dirección M4→M3 está aclarada por el equipo; queda pendiente que el equipo M4 actualice el OpenAPI 1.0.0 desactualizado para que refleje ese flujo. No se propone contactar a M1 como equipo ni modificar su configuración. No publicar una pregunta en un issue sin decisión del usuario.

## Validación integrada del frontend

**Fecha**: 2026-12-01

En el checkout principal, luego de integrar los cambios locales de pruebas, mocks y clientes HTTP, la validación registrada previamente fue:

- `cd frontend && npm test`: 32 archivos y 309 pruebas pasaron.
- `cd frontend && npm run lint`: pasó sin errores.
- `cd frontend && npm run build`: compilación, verificación TypeScript y generación de páginas pasaron.
- `git diff --check`: sin errores de whitespace.

**Revalidación actual (2026-12-01):** la primera ejecución de `npm run build` se bloqueó porque Next.js 16.4.2 estaba afectado por una vulnerabilidad conocida. Se actualizó Next.js y `eslint-config-next` a 16.4.6; luego `npm test` pasó (32 archivos, 322 pruebas), `npm run lint` pasó, `npm run build` pasó y `npx next --version` confirmó 16.4.6. La configuración de Next habilita `experimental.agentUpgrade: "security"`. La instalación reportó 8 advisories en total (7 moderados, 1 crítico); no se aplicaron otras actualizaciones fuera de Next.js y su configuración ESLint.

La simulación T014/T016/T020 cubre las pantallas y transiciones del viaje, pero no ejecuta M6 real. La calificación real se describe en la sección T033. Se agregó una prueba de resultado serializable para el fallo M3 posterior a la aceptación M5, como avance parcial de T015; T015 sigue abierta para los errores de M5/M6 y el cierre confirmado por M6. No se ejecutaron pruebas contra servicios reales ni se usaron credenciales: siguen pendientes la validación en integración del token M6, la verificación de pertenencia de la oferta M5, la correlación exacta de viaje, el flujo real de QR/finalización 4.1.0 y la evidencia M4 (T002–T005/T028). T009, T011, T015, T017–T019 y T021 siguen incompletas o bloqueadas (T033 está implementada y solo falta validarla de punta a punta); el OpenAPI M4 debe alinearse con el flujo confirmado M4→M3. Las pruebas verdes no certifican integraciones reales.

**Revalidación de la rama `feat/frontend-autenticacion-integrada` (2026-12-02):** `npm test -- --run` pasó con 34 archivos y 373 pruebas; `npx tsc --noEmit` pasó sin errores; `npm run lint` pasó sin errores; `npm run build` compiló y generó las páginas correctamente; `git diff --check` no reportó errores (solo avisos de CRLF). `npm run build` mostró un aviso no bloqueante de Next sobre un `package-lock.json` fuera del repositorio (`C:\Users\brisa`). No se ejecutaron integraciones reales contra Keycloak, M5 ni M6.

## Avance de la sexta PR (2026-12-02)

- **M6 4.1.0 verificado en el repositorio del Grupo 12.** La PR [#45](https://github.com/FRRe-DS/2026-12-TPI/pull/45) fue mergeada. El [OpenAPI del commit mergeado](https://github.com/FRRe-DS/2026-12-TPI/blob/2dc7b575de5da9bd0c19cff302343d0145ed03fa/openapi.yaml) confirma que M6 estima la distancia al recibir el par de coordenadas finales sin `distanceKm`. También admite un objeto vacío en el contrato, pero su uso no está confirmado para nuestro entorno. El frontend solicita la posición actual del dispositivo mediante la geolocalización del navegador, con permiso y sin aceptar una posición de caché. La acción valida ambas coordenadas y bloquea el POST si faltan o son inválidas. El backend de M3 puede guardar una ubicación simulada al conectar al conductor y el GET no distingue su origen. La [API de geolocalización](https://www.w3.org/TR/geolocation/) exige un contexto seguro (HTTPS en el entorno desplegado) y autorización de ubicación para el sitio. Si el navegador no ofrece la API, el permiso se deniega o la consulta falla, la UI informa el problema y el viaje sigue abierto en M6. Quedan por verificar la configuración del entorno y la versión desplegada.
- **Llegada y cancelación.** Se revalidan sesión, oferta aceptada M5, detalle M6, conductor y solicitud antes de cada POST. Se propaga el ETag mediante `If-Match` cuando está disponible y se conserva la clave de idempotencia del cliente M6. La cancelación está disponible desde `PENDING_ARRIVAL` y `DRIVER_ARRIVED` con los motivos documentados para el conductor. M6 decide el plazo configurable de `CLIENT_NO_SHOW`. El inicio real espera confirmación de M6 y el inicio simulado sigue disponible en demo.
- **Cierre y disponibilidad.** M3 3.0.1 no documenta una precondición de asignación, versión ni `If-Match` en el PATCH de estado. Una consulta previa seguida del PATCH deja una ventana para pisar otra asignación. El aviso se muestra también al recuperar un viaje cerrado. Ante una confirmación inconsistente o un error, Consultar estado en M6 vuelve a cargar la página con lecturas autorizadas y no reenvía la acción. Falta acordar una actualización M3 que condicione la liberación a la asignación cerrada. Todavía no hay un PATCH de cierre ni una ruta de recuperación para su eventual fallo.
- **Autorización M5 y M6.** El OpenAPI M5 1.5.3 confirma el GET filtrado y el acceso de un servicio autorizado. Falta comprobar que la credencial `grupo-02` con audiencia `grupo-13` y rol `SERVICIO` tenga acceso efectivo. El OpenAPI 4.1.0 describe `sub` como identidad JWT. Queda por confirmar su correspondencia con `id_conductor` y el `driverId` real. Se mantiene la comprobación exacta del identificador canónico de M3.
- **Actualización de backend M3.** El equipo comunicó que `CONDUCTOR` y `OPERADOR` se mapean a `conductor` y `operador`, que se leen `realm_access.roles` y `roles` y que `SERVICIO` no se mapea al rol local. Se verificó en GitHub el merge de la PR [#145](https://github.com/FRRe-DS/2026-15-TPI/pull/145). Su descripción confirma la configuración de integración optativa y la continuidad de `m3` en el frontend. La comunicación del equipo indica `m3` como realm predeterminado del backend. Falta verificar el mapeo y el realm del entorno ejecutado, alinear issuer y JWKS, frontend, backend, Compose y variables, y probar con tokens reales.

## T033 — Calificación real del cliente

- La pantalla reutiliza el formulario de la demo y lo ofrece en modo real cuando M6 confirma `COMPLETED`. La acción verifica otra vez la sesión, la oferta aceptada en M5, la correlación exacta y el conductor. Obtiene el ID del viaje y el del cliente desde el detalle autorizado de M6. El navegador solo aporta puntaje y comentario.
- El POST de M3 3.0.1 exige un entero de 1 a 5 y permite un comentario opcional de hasta 500 caracteres. El reenvío idéntico devuelve `201`; si cambia el contenido, M3 devuelve `409 CALIFICACION_DUPLICADA`. La pantalla conserva el contenido tras un fallo incierto para permitir el mismo reenvío y bloquea el formulario al recibir el conflicto. La calificación no requiere sincronizar disponibilidad ni consultar M2.
- Implementado localmente. Falta probar con servicios desplegados que M5 permita recuperar la oferta tras el cierre, que M6 devuelva el detalle autorizado y que el token del conductor habilite el POST de M3. Queda pendiente confirmar en ese entorno la repetición idéntica y el conflicto.

## T015 y T021 — Errores y recuperación

- Las acciones entregan fallos serializables con módulo, estado, código, mensaje seguro y fecha mínima de reintento cuando llega `Retry-After`. M3 usa `codigo` y `mensaje`; M5 y M6 admiten Problem Details según los contratos revisados. Los detalles remotos y errores internos quedan fuera del mensaje al conductor.
- Una aceptación M5 incierta puede verificarse desde la consulta autorizada de la oferta aceptada y la página de viaje. Una aceptación repetida o un fallo posterior en M3 no disparan otra escritura desde la recuperación. Después de un cierre confirmado en M6, la disponibilidad continúa pendiente. M3 debe ofrecer una actualización atómica vinculada a la asignación antes de implementar o probar un PATCH posterior al cierre.
- En M6, las claves de las acciones con cuerpo incluyen su huella y una confirmación inconsistente exige consultar el viaje antes de volver a operar. El frontend respeta el plazo de `Retry-After` antes de habilitar las acciones correspondientes. La calificación M3 conserva puntaje y comentario ante un resultado incierto. El contrato no ofrece una lectura del voto para el conductor; el reenvío manual idéntico usa la semántica de `201` y el conflicto `409` de M3.
- Las pruebas locales usan dobles. Queda pendiente la validación de autorización y estados reales con M5, M6 y M3, incluida la persistencia de la oferta aceptada, la correspondencia de identidad de conductor y la repetición de calificaciones.

### Revisión de recuperación

- M6 desbloquea las acciones solo tras un GET autorizado del mismo viaje, con identidad, oferta y estado válidos. Una lectura fallida conserva el bloqueo y puede aplicar su propio `Retry-After`.
- M5 consulta el listado autorizado por conductor filtrado por la decisión original, `aceptada` o `rechazada`, y exige coincidencia de oferta y solicitud. La ausencia de coincidencia o un fallo de lectura no habilitan otra decisión. Mientras espera confirmación, el bloqueo se guarda en la pestaña cuando el navegador permite `sessionStorage`. En otras pestañas o dispositivos, la resolución depende del estado y las garantías de M5.
- Un `Retry-After` de M3 tras una aceptación aplica a M3. Se informa junto al estado de sincronización pendiente y no impide consultar M5. Las pruebas usan dobles y no confirman permisos en el entorno desplegado.
