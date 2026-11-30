# Especificación: Cierre de la verificación del contrato 3.0.1

**Rama**: `test/cobertura-contrato-3-0-1`

**Fecha**: 2026-11-29

**Estado**: Borrador

**Entrada**: PRs #128, #129, #132 y #133 integradas en `dev`; contrato `3.0.1` vigente.

## Contexto

La PR #128 implementó las calificaciones y el lote de ofertas de M5. La #129 habilitó `OCUPADO` en `PATCH /conductores/{id_conductor}/estado` y completó el retiro de `responderSolicitud` con su prueba de regresión. La #132 movió el lote a `POST /solicitudes/ofertas/lotes` y subió el contrato a `3.0.1`. La #133 actualizó solo documentación.

El backend ya tiene cobertura unitaria y de API amplia para esas piezas. Lo que falta es demostrar el contrato completo de 19 operaciones sin rutas de más, verificar las operaciones nuevas contra PostgreSQL real, cubrir concurrencia y comprobar el camino feliz con tokens reales de Keycloak. El ajuste del frontend queda a cargo del grupo Frontend y se registra como dependencia, no como tarea de esta suite.

Esta funcionalidad **no implementa reglas de negocio nuevas**: agrega y corrige pruebas.

## Escenarios de usuario y pruebas

### Historia 1 — Contrato 3.0.1 exacto y verificable (Prioridad: P1)

Como equipo de verificación, queremos que el contrato y el código expongan exactamente las 19 operaciones de la versión `3.0.1`, para que una ruta nueva, retirada o mal documentada haga fallar CI.

**Por qué esta prioridad**: el contrato es la frontera con M4, M5 y M2. Una operación de más o de menos rompe integraciones sin que los tests actuales lo detecten.

**Prueba independiente**: ejecutar `backend/tests/contrato` y `backend/tests/api/test_paridad_rutas.py` sin Docker.

**Escenarios de aceptación**:

1. **Dado** el YAML de `docs/contract/openapi.yaml`, **cuando** se enumeran sus `paths` y métodos, **entonces** el conjunto es exactamente el de las 19 operaciones esperadas, sin `POST /solicitudes` ni `POST /solicitudes/{id_solicitud}` y con `info.version = 3.0.1`.
2. **Dado** el código de la API, **cuando** se compara su OpenAPI generado con el contrato, **entonces** coinciden rutas, métodos y `operationId`, y la versión de `crear_app()` coincide con la del YAML.
3. **Dado** el catálogo de errores, **cuando** se revisan los ejemplos y las respuestas declaradas, **entonces** `ACCESO_PROHIBIDO`, `SOLICITUD_DUPLICADA`, `CALIFICACION_DUPLICADA`, `CONDUCTOR_NO_HABILITADO`, `LIMITE_DE_SOLICITUDES` y `SERVICIO_TEMPORALMENTE_NO_DISPONIBLE` están cubiertos donde corresponde.
4. **Dado** las operaciones `recibirOfertas`, `calificarConductor` y `calificarCliente`, **cuando** se envían respuestas reales, **entonces** se validan contra el esquema del YAML con `openapi-core`, no solo contra los ejemplos.

### Historia 2 — Integración HTTP → PostgreSQL (Prioridad: P1)

Como equipo de verificación, queremos ejercitar las operaciones nuevas por HTTP contra PostgreSQL real, para comprobar persistencia, idempotencia y atomicidad que los dobles no demuestran.

**Por qué esta prioridad**: la #128 y la #132 agregaron persistencia nueva (ofertas y calificaciones) y la #129 cambió transiciones de estado. Los tests de repositorio prueban SQL aislado, no el recorrido completo.

**Prueba independiente**: con la base migrada y el seed cargado, enviar ofertas, calificaciones y cambios de estado y leer lo persistido.

**Escenarios de aceptación**:

1. **Dado** un lote válido de M5, **cuando** se envía por `POST /solicitudes/ofertas/lotes`, **entonces** responde `200` con `ofertas_recibidas`, todas las ofertas quedan `PENDIENTE` y el `GET /conductores/{id}/solicitudes` las muestra.
2. **Dado** el mismo lote reenviado, **cuando** se repite la petición, **entonces** no se duplican filas; con el mismo `oferta_id` y datos distintos responde `409 SOLICITUD_DUPLICADA`; un lote nuevo vencido responde `422`; un conductor inexistente responde `404` y no persiste ninguna oferta.
3. **Dado** un conductor con calificaciones en el seed, **cuando** M2 registra una calificación nueva, **entonces** responde `201`, se guarda la fila y `suma_puntajes`/`cantidad_calificaciones` se actualizan una sola vez; el promedio se expone con dos decimales.
4. **Dado** un reenvío idéntico o una calificación con otro puntaje, **cuando** se procesa, **entonces** el idéntico devuelve la existente con `201` y el distinto responde `409 CALIFICACION_DUPLICADA` sin tocar los totales.
5. **Dado** un conductor `DISPONIBLE` con vehículo activo aprobado, **cuando** pide `OCUPADO`, **entonces** queda `OCUPADO` y no cambian ubicación ni vehículo activo; desde `CONECTADO` o `DESCONECTADO` responde `409 TRANSICION_INVALIDA` y no persiste cambios.

### Historia 3 — Concurrencia sobre ofertas, calificaciones y estado (Prioridad: P1)

Como equipo de verificación, queremos demostrar que dos peticiones simultáneas no duplican ofertas ni calificaciones y no pierden cambios de estado.

**Por qué esta prioridad**: la idempotencia y el bloqueo por conductor son la defensa contra reintentos de M5/M2 y contra carreras entre la app y M2.

**Prueba independiente**: dos clientes HTTP independientes coordinados por una barrera, sin `sleep`, contra PostgreSQL real.

**Escenarios de aceptación**:

1. **Dado** dos lotes idénticos enviados a la vez, **cuando** terminan, **entonces** ambos responden `200` y existe una sola fila por `oferta_id`.
2. **Dado** dos calificaciones simultáneas del mismo `id_viaje`, **cuando** terminan, **entonces** los totales se actualizan una sola vez; si el puntaje difiere, una responde `201` y la otra `409 CALIFICACION_DUPLICADA`.
3. **Dado** dos `PATCH /estado` simultáneos o un `PATCH` junto con una calificación, **cuando** terminan, **entonces** no se pierde ningún cambio confirmado y el estado final es uno de los válidos, nunca una combinación imposible.

### Historia 4 — Camino feliz con Keycloak y Compose (Prioridad: P2)

Como equipo de verificación, queremos repetir el recorrido de servicio y conductor con tokens reales, para comprobar que la matriz de roles del contrato se cumple fuera de los dobles.

**Por qué esta prioridad**: los tests de API usan tokens firmados; solo el E2E demuestra que Keycloak emite los roles y claims que la API espera.

**Prueba independiente**: levantar el Compose, obtener tokens por OIDC y ejecutar las operaciones permitidas y denegadas.

**Escenarios de aceptación**:

1. **Dado** un token real de `servicio`, **cuando** envía un lote, lee estado y ubicación y registra una calificación de conductor, **entonces** recibe `200`/`201` según corresponda.
2. **Dado** un token real de conductor, **cuando** pasa a `OCUPADO` desde `DISPONIBLE` y registra su calificación al cliente, **entonces** recibe `200`/`201` y los datos quedan persistidos.
3. **Dado** un token de conductor u operador, **cuando** intenta enviar un lote o calificar al conductor, **entonces** recibe `403 SIN_PERMISOS`; **dado** un token de `servicio`, **cuando** intenta `PATCH /estado` o calificar al cliente, **entonces** también recibe `403` y no cambia nada.

### Dependencia con Frontend (fuera de esta suite)

El frontend todavía invoca `POST /solicitudes/{id_solicitud}` y la pantalla `/solicitudes` muestra Aceptar y Rechazar. Esa corrección corresponde al grupo Frontend y se registra como dependencia para el flujo real; Testing no agrega ni modifica pruebas de la interfaz web. La API que la app necesitará después del ajuste (`PATCH /estado` con `OCUPADO`) sí queda cubierta por la Historia 4 y por la integración PostgreSQL.

## Casos límite

- El contrato conserva una operación retirada o le falta una de las 19: el test de conjunto exacto debe fallar.
- El YAML y `crear_app()` declaran versiones distintas: el test de sincronía debe fallar.
- Un ejemplo usa un código de error que no está en `CODIGOS_POR_ESTADO`: el test debe fallar.
- Un lote contiene una oferta inválida junto con válidas: no debe persistirse ninguna.
- Un lote repite `oferta_id` o `id_conductor` dentro del mismo envío: responde `422`.
- Un reenvío idéntico llega después de `vence_en`: sigue siendo idempotente y responde `200`.
- Dos calificaciones del mismo viaje llegan a la vez con el mismo puntaje: los totales se actualizan una vez.
- Dos calificaciones del mismo viaje llegan a la vez con puntajes distintos: una gana y la otra recibe `409`.
- Un `PATCH /estado` y una calificación se ejecutan a la vez sobre el mismo conductor: el bloqueo de fila evita perder cambios.
- La base no está disponible o Docker no responde: los tests requeridos fallan, no se omiten.
- El seed cambia de IDs: las pruebas deben leer las constantes del seed, no hardcodear UUID sueltos.
- Un token `servicio` intenta una escritura que no le corresponde o un conductor opera sobre otro: `403` sin cambios persistidos.

## Requisitos

### Requisitos funcionales

- **FR-101**: La suite de contrato DEBE comparar el conjunto exacto de operaciones del YAML con las 19 esperadas y fallar ante cualquier operación de más o de menos.
- **FR-102**: La suite DEBE verificar que `info.version` y la versión de `crear_app()` son `3.0.1`.
- **FR-103**: La suite DEBE verificar que `POST /solicitudes` y `POST /solicitudes/{id_solicitud}` no existen ni en el contrato ni en el código.
- **FR-104**: `CODIGOS_POR_ESTADO` DEBE incluir `ACCESO_PROHIBIDO`, `SOLICITUD_DUPLICADA`, `CALIFICACION_DUPLICADA`, `CONDUCTOR_NO_HABILITADO`, `LIMITE_DE_SOLICITUDES` y `SERVICIO_TEMPORALMENTE_NO_DISPONIBLE`, y los ejemplos del YAML DEBEN usar solo códigos declarados.
- **FR-105**: Las 19 operaciones DEBEN tener ejemplo de cuerpo de petición cuando corresponda y ejemplo de respuesta 2xx; el `PATCH /estado` DEBE incluir un ejemplo con `OCUPADO`.
- **FR-106**: Las respuestas reales de `recibirOfertas`, `calificarConductor` y `calificarCliente` DEBEN validarse contra el YAML con `openapi-core`.
- **FR-107**: `test_paridad_rutas.py` DEBE declarar los 19 pares ruta/método y sus `operationId`, y comprobar que las dos rutas retiradas responden `404`.
- **FR-108**: La suite DEBE verificar por HTTP y contra PostgreSQL real el lote de ofertas: alta, idempotencia, `409`, `422`, `404` y atomicidad.
- **FR-109**: La suite DEBE verificar por HTTP y contra PostgreSQL real la calificación del conductor: `201`, persistencia, actualización única de totales, promedio con dos decimales, reenvío idempotente y `409`.
- **FR-110**: La suite DEBE verificar por HTTP y contra PostgreSQL real la calificación al cliente: `201`, persistencia, idempotencia por `(id_conductor, id_viaje)`, `403` ajeno y `422` por comentario mayor a 500 caracteres.
- **FR-111**: La suite DEBE verificar por HTTP y contra PostgreSQL real que `OCUPADO` solo se acepta desde `DISPONIBLE`, que es idempotente desde `OCUPADO`, que los demás orígenes dan `409` y que no cambia ubicación ni vehículo activo.
- **FR-112**: La suite DEBE demostrar con peticiones concurrentes que los lotes y las calificaciones no se duplican y que los totales se actualizan una sola vez.
- **FR-113**: La suite DEBE demostrar con peticiones concurrentes que `PATCH /estado` y el alta de calificación no pierden cambios confirmados.
- **FR-114**: El E2E DEBE usar tokens reales de Keycloak para `servicio`, `conductor` y `operador`, y cubrir el camino feliz de las operaciones nuevas.
- **FR-115**: El E2E DEBE comprobar que las escrituras no permitidas por rol responden `403` y no modifican datos.
- **FR-116**: Las pruebas DEBEN ejecutarse en los jobs existentes de `ci.yml` (`contrato`, `test` y `entorno`), sin crear jobs paralelos ni permitir omisiones.
- **FR-117**: Las pruebas DEBEN usar datos propios o del seed documentado y no depender del orden de ejecución.
- **FR-118**: Las pruebas NO DEBEN modificar reglas de negocio ni esquemas; si una prueba revela un defecto, se registra y se corrige en la capa que corresponda con su propio ciclo Red/Green.

### Entidades clave

- **Operación del contrato**: par método/ruta con `operationId`, roles, respuestas y ejemplos; el alcance vigente es de 19.
- **Oferta de M5**: fila de `solicitud` con `oferta_id`, `solicitud_id`, `id_viaje`, `vence_en`, estado `PENDIENTE` o `VENCIDA` calculado; M3 no guarda aceptación.
- **Calificación al conductor**: fila de `calificacion` con `id_viaje`, `puntaje` y conductor; alimenta `suma_puntajes` y `cantidad_calificaciones`.
- **Calificación al cliente**: fila de `calificacion_cliente` con `id_viaje`, `id_cliente`, `puntaje_cli` y `comentario_cli`; única por conductor y viaje.
- **Estado operativo**: `DESCONECTADO`, `CONECTADO`, `DISPONIBLE` u `OCUPADO`, con fecha de último cambio, vehículo activo y ubicación.
- **Catálogo de errores**: códigos por estado HTTP declarados en el contrato y usados por los ejemplos.

## Criterios de éxito

### Resultados medibles

- **SC-101**: En CI, el test de contrato enumera exactamente 19 operaciones y falla si se agrega o retira una.
- **SC-102**: La versión del YAML y la de la app coinciden en `3.0.1` y el test lo verifica.
- **SC-103**: Ningún ejemplo del contrato usa un código de error ausente de `CODIGOS_POR_ESTADO`.
- **SC-104**: Las respuestas reales de las 3 operaciones nuevas validan contra el YAML con `openapi-core`.
- **SC-105**: En PostgreSQL real, un lote se persiste completo o no se persiste; el reenvío no duplica y los conflictos devuelven los códigos acordados.
- **SC-106**: En PostgreSQL real, cada calificación actualiza los totales exactamente una vez y el promedio coincide con dos decimales.
- **SC-107**: `OCUPADO` deja el estado persistido y no altera ubicación ni vehículo activo; los orígenes inválidos responden `409`.
- **SC-108**: Las pruebas concurrentes son deterministas: una sola fila por clave y totales actualizados una vez.
- **SC-109**: El E2E con Keycloak recorre el camino feliz de servicio y conductor y las denegaciones por rol sin omisiones.
- **SC-110**: Los tres jobs afectados de `ci.yml` ejecutan las suites nuevas sin jobs paralelos y sin tests omitidos.

## Supuestos

- `dev` ya contiene el contrato `3.0.1`, las migraciones `0002`–`0004` y el seed con ofertas y calificaciones.
- El backend no necesita cambios de negocio para que estas pruebas pasen; si alguno falla, el defecto se reporta a Backend con su test Red.
- El ajuste del frontend (dejar de responder ofertas en M3 e informar `OCUPADO` después de la aceptación en M5) es responsabilidad del grupo Frontend. Se registra como dependencia y Testing solo cubre la API que la app consumirá.
- Docker está disponible en CI y en el entorno local para las suites de integración y E2E.
- Los tests de integración usan la base de prueba del `conftest.py` existente, no una base compartida entre pruebas.
- El umbral de cobertura vigente se mantiene; estas pruebas no lo bajan.
- Los IDs del seed se leen desde `infra/seed/cargar_datos.py`; no se inventan UUID.

## Fuera de alcance

- Cambios de reglas de negocio, esquemas o migraciones.
- Pruebas de rendimiento, carga o seguridad ofensiva.
- Pruebas de los módulos M1, M4, M5 o M2 como servicios desplegados.
- Reemplazar Keycloak por tokens firmados en el E2E.
- Crear jobs nuevos de CI.
- Pruebas y cambios de la interfaz web (`frontend/`): los cubre el grupo Frontend. Testing solo reporta la ruta retirada como dependencia.
