# Especificación de la Funcionalidad: Integraciones de M3 con M2, M4, M5 y M6 (backend)

**Rama de la Funcionalidad**: `docs/spec-integraciones-m5-m6`

**Creada**: 2026-11-24 | **Reformada**: 2026-11-28 según el contrato 3.0.0

**Estado**: Borrador para revisión

**Entrada**: Lo que falta en el backend de los issues #111 (ofertas de M5), #112 (ubicación y estado con M4), #113 (calificaciones) y #125 (base de datos). Referencia: contrato `docs/contract/openapi.yaml`, versión **3.0.1** (PR #126), que ya define las operaciones y los errores. Backend plantea la lógica, los endpoints y el modelo de datos que hace falta; los cambios en la base son del grupo de Datos y seguridad.

## Cómo se integra M3 con los otros módulos

M3 **no llama a ningún módulo**: solo recibe pedidos y responde consultas. Lo que cambió respecto del primer borrador:

| Módulo | Qué hace con M3 | Cómo |
|---|---|---|
| M5 | Envía las ofertas de una solicitud | `POST /solicitudes/ofertas/lotes` (lote), rol `servicio` |
| M5 | Consulta `id_vehiculo_activo` | `GET /conductores/{id}/estado`, ya existe |
| M2 | Registra la calificación que un cliente le da al conductor | `POST /conductores/{id}/calificaciones`, rol `servicio` |
| M4 | Consulta habilitación, vehículos, estado y ubicación | Con `GET`, ya existen. M3 no le empuja nada |
| M6 | Nada: no llama a M3 ni M3 a M6 | La app del conductor llama a M6 directo y después informa el estado a M3 |
| App del conductor | Responde ofertas en M5, opera el viaje en M6 y informa el estado a M3 | `PATCH /conductores/{id}/estado` (acepta `OCUPADO`); `POST /conductores/{id}/calificaciones-cliente` |

Por eso se descartan los clientes HTTP hacia M5 y M6 y la operación `POST /solicitudes/{id_solicitud}` (aceptar o rechazar), que se retira del contrato y del código.

## Alcance

**En alcance** (operaciones del contrato 3.0.1 que todavía no están en el código):

| # | Operación | Quién la llama | Rol | Issue |
|---|---|---|---|---|
| 1 | `POST /solicitudes/ofertas/lotes` (`recibirOfertas`) | M5 | `servicio` | #111 |
| 2 | `GET /conductores/{id_conductor}/solicitudes` con la oferta nueva (`Solicitud`) | App del conductor | `conductor`, `operador` | #111 |
| 3 | `POST /conductores/{id_conductor}/calificaciones` (`calificarConductor`) | M2 | `servicio` | #113 |
| 4 | `POST /conductores/{id_conductor}/calificaciones-cliente` (`calificarCliente`) | App del conductor | `conductor` (propio), `operador` | #113 |
| 5 | `PATCH /conductores/{id_conductor}/estado` acepta `OCUPADO` | App del conductor | `conductor`, `operador` | #111 |
| 6 | Retiro de `POST /solicitudes/{id_solicitud}` (`responderSolicitud`) del código | — | — | #111 |

Además: el rol `servicio` es la cuenta compartida de M4, M5 y M2; lee lo que ya leía y suma solo las escrituras 1 y 3.

**Fuera de alcance:**

- **Base de datos (Datos y seguridad, #125):** migraciones, tablas, restricciones y seed. Este spec solo describe qué datos hacen falta.
- **Token y acceso (Datos y seguridad):** cuenta técnica compartida, cómo cada módulo obtiene su token, el claim que M6 lee para el id del conductor (M6 espera un token de M1; el nuestro sale del realm `m3` con `id_conductor`). Lo resuelven o refactorizan ellos.
- **Aceptar o rechazar una oferta:** lo hace el conductor en M5 (`POST /ofertas/{oferta_id}/responder`). Falta acordar con M5 quién lo llama (ver *Dependencias*).
- **Acciones del viaje** (llegada, finalización, cancelación): la app las llama en M6.
- **Ubicación y estado hacia M4:** M4 los consulta con `GET`; M3 no los empuja.
- **Frontend:** la pantalla de ofertas usa la ruta que se retira (`frontend/src/lib/api.ts`, `frontend/src/app/solicitudes/page.tsx`); lo ajusta Frontend. No se toca `app-conductor/`.
- **Pruebas de contrato e integración contra servicios** (Testing), salvo las del propio backend.
- **Verificar con M5 o M6** que una aceptación o un viaje existan: M3 confía en lo que le informan.

## Escenarios de Usuario y Pruebas *(obligatorio)*

### Historia 1 - M5 envía las ofertas de una solicitud (Prioridad: P1)

M5 elige varios conductores para una solicitud y manda un lote con una oferta por conductor. M3 las guarda como `PENDIENTE` y cada conductor ve la suya.

**Por qué esta prioridad**: sin esto no hay ofertas; hoy solo se cargan en la base.

**Prueba independiente**: con un token `servicio`, enviar un lote de dos conductores y listar las solicitudes de cada uno.

**Escenarios de aceptación**:

1. **Dado** un lote válido (`solicitud_id`, `tipo_vehiculo`, coordenadas, `vence_en` y `ofertas` con `oferta_id` y `conductor_id`), **cuando** M5 lo envía, **entonces** M3 responde `200` con `{ solicitud_id, ofertas_recibidas }` y cada conductor ve su oferta `PENDIENTE` en `GET /conductores/{id}/solicitudes`.
2. **Dado** un lote ya guardado, **cuando** M5 lo reenvía idéntico (mismos `oferta_id` y datos), **entonces** M3 responde `200` sin crear otras ofertas, aunque `vence_en` ya haya pasado.
3. **Dado** un lote con ofertas ya guardadas idénticas y otras nuevas, **cuando** se envía, **entonces** guarda las nuevas y responde `200`; `ofertas_recibidas` es la cantidad de ofertas del lote.
4. **Dado** un `oferta_id` ya guardado con otros datos, **cuando** llega el lote, **entonces** M3 responde `409 SOLICITUD_DUPLICADA` y no guarda nada.
5. **Dado** un lote con un conductor inexistente, **cuando** se envía, **entonces** responde `404 NO_ENCONTRADO` y no guarda ninguna oferta.
6. **Dado** un lote con `oferta_id` o `conductor_id` repetidos, con más de 50 ofertas, con coordenadas fuera de rango, con `tipo_vehiculo` desconocido o con `vence_en` pasado (y no es un reenvío), **cuando** se envía, **entonces** responde `422 DATOS_INVALIDOS`; si el cuerpo está mal formado, `400`.
7. **Dado** un conductor `CONECTADO` o sin vehículo del `tipo_vehiculo`, **cuando** M5 le ofrece, **entonces** M3 la guarda igual: M5 ya reservó al conductor con M4.
8. **Dado** un token `conductor` u `operador`, **cuando** intenta enviar un lote, **entonces** `403`; sin token o inválido, `401`.

---

### Historia 2 - El conductor ve sus ofertas (Prioridad: P1)

**Prueba independiente**: con una oferta guardada, listar como el conductor.

**Escenarios de aceptación**:

1. **Dado** un conductor con ofertas, **cuando** consulta `GET /conductores/{id}/solicitudes`, **entonces** cada una trae `oferta_id`, `solicitud_id`, `id_conductor`, `tipo_vehiculo`, las cuatro coordenadas, `estado` y `vence_en`.
2. **Dado** una oferta cuyo `vence_en` ya pasó, **cuando** se lista, **entonces** su estado es `VENCIDA`; si no, `PENDIENTE`. El filtro `estado` usa esos dos valores.
3. **Dado** un conductor distinto del dueño, **cuando** consulta, **entonces** `403 ACCESO_PROHIBIDO`; el operador puede consultar cualquiera.
4. **Dado** la API, **cuando** se llama a `POST /solicitudes/{id_solicitud}`, **entonces** la ruta no existe (`404`): se retiró.

---

### Historia 3 - El conductor queda `OCUPADO` después de aceptar en M5 (Prioridad: P1)

La app acepta la oferta en M5 y después informa a M3.

**Prueba independiente**: con un conductor `DISPONIBLE`, pedir `OCUPADO` por `PATCH`.

**Escenarios de aceptación**:

1. **Dado** un conductor `DISPONIBLE`, **cuando** pide `OCUPADO`, **entonces** `200` y queda `OCUPADO`.
2. **Dado** un conductor ya `OCUPADO`, **cuando** pide `OCUPADO`, **entonces** `200` sin cambios (reintento).
3. **Dado** un conductor `DESCONECTADO` o `CONECTADO`, **cuando** pide `OCUPADO`, **entonces** `409 TRANSICION_INVALIDA` y no cambia nada.
4. **Dado** un conductor `OCUPADO`, **cuando** pide `DISPONIBLE` al terminar o cancelar el viaje en M6, **entonces** vuelve a `DISPONIBLE` (regla ya vigente).
5. **Dado** cualquier caso, **cuando** M3 resuelve el pedido, **entonces** no verifica con M5 que la aceptación haya ocurrido.

---

### Historia 4 - M2 registra la calificación del conductor (Prioridad: P1)

**Prueba independiente**: con un token `servicio`, calificar a un conductor y consultarlo.

**Escenarios de aceptación**:

1. **Dado** un conductor existente, **cuando** M2 envía `{ id_viaje, puntaje }` con puntaje entero de 1 a 5, **entonces** `201` con `{ id, id_viaje, id_conductor, puntaje, fecha }` y el conductor suma una calificación y recalcula su `puntaje_promedio`.
2. **Dado** un viaje ya calificado, **cuando** M2 reenvía el mismo `id_viaje` y `puntaje`, **entonces** `201` con la calificación existente y no vuelve a sumar.
3. **Dado** un viaje ya calificado, **cuando** llega otro `puntaje`, **entonces** `409 CALIFICACION_DUPLICADA` y el promedio no cambia.
4. **Dado** un conductor que no existe, **cuando** M2 califica, **entonces** `404`. M3 no valida el viaje: no lo conoce.
5. **Dado** un puntaje fuera de 1 a 5 o no entero, o `id_viaje` ausente o no UUID, **cuando** se envía, **entonces** `422 DATOS_INVALIDOS`.
6. **Dado** varias calificaciones simultáneas para un conductor, **cuando** se procesan, **entonces** ninguna se pierde: cantidad y promedio coinciden con todas.
7. **Dado** un token `conductor` u `operador`, **cuando** intenta calificar, **entonces** `403`; sin token o inválido, `401`.

---

### Historia 5 - El conductor califica al cliente (Prioridad: P2)

**Prueba independiente**: como conductor, calificar a un cliente y repetir.

**Escenarios de aceptación**:

1. **Dado** un conductor, **cuando** envía `{ id_viaje, id_cliente, puntaje_cli, comentario_cli }` con puntaje de 1 a 5 y comentario de hasta 500 caracteres (opcional), **entonces** `201` con la calificación (`id`, datos enviados, `id_conductor`, `fecha`).
2. **Dado** un viaje ya calificado por ese conductor, **cuando** reenvía los mismos datos, **entonces** `201` con la existente; con otro puntaje o comentario, `409 CALIFICACION_DUPLICADA`.
3. **Dado** un puntaje inválido o un comentario de más de 500 caracteres, **cuando** se envía, **entonces** `422 DATOS_INVALIDOS`.
4. **Dado** un conductor que no existe, **entonces** `404`; otro conductor que el dueño, `403 ACCESO_PROHIBIDO`; el operador puede.
5. **Dado** un token `servicio`, **cuando** intenta calificar al cliente, **entonces** `403`.
6. **Dado** cualquier caso, **entonces** M3 solo guarda: no reenvía a M2 ni a otro módulo ni valida el viaje o el cliente.

---

### Historia 6 - M4 sigue leyendo con la cuenta de servicio (Prioridad: P2)

Sumar las escrituras de M5 y M2 al rol `servicio` no le abre otras.

**Escenarios de aceptación**:

1. **Dado** un token `servicio`, **cuando** consulta el listado de conductores, un conductor, su estado o su ubicación, **entonces** se permite, como hasta ahora.
2. **Dado** un token `servicio`, **cuando** intenta cualquier otra escritura (estado, habilitación, documentación, vehículo, calificar al cliente), **entonces** `403`.

---

## Casos Borde

- **Lote que falla a medio camino:** se guarda completo o no se guarda; un conductor inexistente o un choque de datos no deja ofertas a medias.
- **Dos lotes iguales en simultáneo:** queda una sola oferta por `oferta_id`.
- **Mismo conductor en dos solicitudes distintas:** es válido; cada oferta tiene su `oferta_id`.
- **Oferta vencida:** sigue guardada y se lista como `VENCIDA`; M3 no la borra.
- **Ofertas que nunca llegan a `ACEPTADO` o `RECHAZADO`:** M3 no registra la respuesta; esos estados dejan de usarse. Las filas existentes con esos valores las resuelve la migración de Datos y seguridad.
- **Mismo viaje calificado por M2 y por otro `id_viaje`:** son independientes; la unicidad es por `id_viaje` (conductor) y por (`id_conductor`, `id_viaje`) (cliente).
- **Id que no es UUID en el path:** `400 SOLICITUD_INVALIDA`, como en el resto de la API.
- **`PATCH` a `OCUPADO` con ubicación en el cuerpo:** se respeta lo que ya hace el endpoint para el resto de los estados.

## Requisitos *(obligatorio)*

### Requisitos Funcionales

**Ofertas (M5 → M3)**

- **FR-001**: M3 MUST recibir en `POST /solicitudes/ofertas/lotes` un lote con `solicitud_id`, `tipo_vehiculo` (`AUTO` o `MOTO`), `origen_latitud`, `origen_longitud`, `destino_latitud`, `destino_longitud`, `vence_en` y `ofertas` (cada una con `oferta_id` y `conductor_id`), y guardar una oferta `PENDIENTE` por conductor.
- **FR-002**: El lote MUST guardarse completo o no guardarse.
- **FR-003**: M3 MUST responder `200` con `{ solicitud_id, ofertas_recibidas }`, donde `ofertas_recibidas` es la cantidad de ofertas del lote.
- **FR-004**: Un reenvío idéntico (mismos `oferta_id` y datos) MUST responder `200` sin crear ofertas, aunque `vence_en` haya pasado: la idempotencia se evalúa antes que el vencimiento. Un lote mixto guarda solo las nuevas.
- **FR-005**: Un `oferta_id` existente con otros datos MUST responder `409 SOLICITUD_DUPLICADA` sin guardar nada.
- **FR-006**: M3 MUST responder `404 NO_ENCONTRADO` si algún conductor no existe, sin guardar ninguna oferta.
- **FR-007**: M3 MUST responder `422 DATOS_INVALIDOS` por `oferta_id` o `conductor_id` repetido en el lote, más de 50 ofertas, coordenadas fuera de rango (latitud −90..90, longitud −180..180), `tipo_vehiculo` desconocido o `vence_en` no posterior a la hora del servidor (si no es un reenvío).
- **FR-008**: M3 MUST NOT exigir que el conductor esté `DISPONIBLE`, habilitado ni tenga un vehículo del tipo.
- **FR-009**: `POST /solicitudes/ofertas/lotes` MUST estar reservado al rol `servicio`.
- **FR-010**: `GET /conductores/{id_conductor}/solicitudes` MUST devolver `oferta_id`, `solicitud_id`, `id_conductor`, `tipo_vehiculo`, las cuatro coordenadas, `estado` (`PENDIENTE` o `VENCIDA`, calculado con `vence_en`) y `vence_en`, y filtrar por `estado`.
- **FR-011**: M3 MUST NOT exponer `POST /solicitudes/{id_solicitud}`; se retiran su caso de uso, router, esquemas, errores y pruebas.

**Estado**

- **FR-012**: `PATCH /conductores/{id_conductor}/estado` MUST aceptar `OCUPADO` desde `DISPONIBLE`, responder `200` sin cambios si ya está `OCUPADO` y `409 TRANSICION_INVALIDA` desde `DESCONECTADO` o `CONECTADO`.
- **FR-013**: M3 MUST NOT verificar con M5 ni con M6 las transiciones a `OCUPADO` ni de vuelta a `DISPONIBLE`.

**Calificación del conductor (M2 → M3)**

- **FR-014**: M3 MUST registrar `{ id_viaje, puntaje }` enviado con rol `servicio`, con puntaje entero de 1 a 5, y responder `201` con `id`, `id_viaje`, `id_conductor`, `puntaje` y `fecha`.
- **FR-015**: M3 MUST sumar el puntaje y una unidad a la cantidad del conductor en la misma transacción que guarda la calificación.
- **FR-016**: Un `id_viaje` MUST contarse una sola vez: reenvío idéntico `201` con la existente; otro puntaje, `409 CALIFICACION_DUPLICADA`.
- **FR-017**: M3 MUST responder `404` si el conductor no existe y `422 DATOS_INVALIDOS` si el puntaje o el `id_viaje` son inválidos. M3 MUST NOT validar contra una oferta ni contra el viaje.
- **FR-018**: Calificaciones simultáneas del mismo conductor MUST registrarse todas.
- **FR-019**: Solo el rol `servicio` MUST poder calificar al conductor.

**Calificación del cliente (app → M3)**

- **FR-020**: M3 MUST guardar `{ id_viaje, id_cliente, puntaje_cli, comentario_cli }` del conductor, con `puntaje_cli` de 1 a 5 y `comentario_cli` opcional de hasta 500 caracteres, y responder `201` con la calificación.
- **FR-021**: Un viaje MUST calificarse una sola vez por conductor: reenvío idéntico `201`; otros datos, `409 CALIFICACION_DUPLICADA`.
- **FR-022**: Solo el conductor dueño y el operador MUST poder usarla; `servicio` recibe `403`. `404` si el conductor no existe, `422` por datos inválidos.
- **FR-023**: M3 MUST NOT reenviar esta calificación ni validar el viaje o el cliente.

**Rol `servicio` y acceso**

- **FR-024**: `servicio` MUST seguir leyendo conductores, vehículos, estado y ubicación y escribir únicamente en FR-001 y FR-014.
- **FR-025**: Las operaciones nuevas MUST responder `401` sin token o inválido y `400 SOLICITUD_INVALIDA` si un id del path no es UUID.

### Entidades Clave

- **Solicitud (oferta de M5)**: `oferta_id` (único; clave de idempotencia), `solicitud_id`, conductor, `tipo_vehiculo`, origen y destino (latitud y longitud), `vence_en` y `estado` (`PENDIENTE`; `VENCIDA` se calcula). No hay respuesta ni `id_viaje`.
- **Calificación del conductor**: `id`, conductor, `id_viaje` (único), `puntaje` (1..5), `fecha`.
- **Calificación del cliente**: `id`, conductor, `id_viaje`, `id_cliente`, `puntaje_cli` (1..5), `comentario_cli` (opcional, hasta 500), `fecha`. Única por (conductor, `id_viaje`).
- **Conductor**: suma de puntajes y cantidad de calificaciones; `estado` admite `OCUPADO` por `PATCH`.

## Criterios de Éxito *(obligatorio)*

### Resultados Medibles

- **SC-001**: M5 envía un lote y cada conductor ve su oferta en su lista en menos de 1 segundo, sin cargar nada en la base.
- **SC-002**: Enviar el mismo lote o la misma calificación 10 veces, también en simultáneo, deja exactamente un registro por oferta o por viaje.
- **SC-003**: Con 20 calificaciones simultáneas distintas para un conductor, cantidad y promedio coinciden con las 20.
- **SC-004**: Un lote que falla (conductor inexistente, conflicto, datos inválidos) deja 0 ofertas guardadas.
- **SC-005**: El contrato y el código coinciden: sale `RETIRADAS_DEL_CONTRATO` de la paridad de rutas, el `xfail` de `OCUPADO` pasa y el `xfail` de campos pendientes de las ofertas deja de hacer falta.
- **SC-006**: Un token `servicio` obtiene `403` en el 100 % de las escrituras que no son enviar un lote o calificar al conductor.

## Dependencias con otros grupos

- **Datos y seguridad (DB, #125):** tabla de ofertas con el modelo nuevo, `calificacion` y `calificacion_cliente`, migración reversible, seed y tratamiento de filas existentes con `ACEPTADO` o `RECHAZADO`. Backend entrega el modelo en [data-model.md](./data-model.md).
- **Datos y seguridad (acceso, #123):** token de M6 (M1 frente al realm `m3`), cuenta `servicio` compartida (separar o no por módulo).
- **M5:** el contrato espera que *el servicio M3 autenticado* llame a `POST /ofertas/{oferta_id}/responder`, y acá lo hace la app. Hay que acordar que M5 acepte el token del conductor, o definir otra forma. También: no reintentar los `4xx` de `POST /solicitudes/ofertas/lotes` y el máximo de 50 ofertas. La ruta del lote ya se acordó con M5 (contrato 3.0.1).
- **M2:** conseguir su contrato y confirmar que llama a `POST /conductores/{id}/calificaciones` con el `id_viaje`.
- **M4:** consulta por `GET`; no se necesita nada nuevo de M3.
- **Frontend:** ajustar la pantalla de ofertas (usa la ruta retirada) y pasar a llamar a M5, a M6 y al `PATCH` de estado.
- **Testing:** pruebas de contrato e integración de las operaciones nuevas.

Los pedidos a otros grupos van por issue o comentario de PR, no por archivos versionados.

## Supuestos

- El contrato 3.0.1 es la fuente de verdad; si un módulo pide un cambio se hace un contrato nuevo.
- El rol `servicio` es una sola cuenta compartida por M4, M5 y M2; M3 no distingue quién llama. Es un riesgo aceptado: cualquiera con ese token puede calificar a cualquier conductor.
- Los ids son UUID v4.
- «Mismos datos» en un reenvío significa que coinciden todos los campos de la oferta y del lote (`solicitud_id`, `tipo_vehiculo`, coordenadas, `vence_en`, `conductor_id`).
- M3 nunca conoce el `id_viaje` de M5; lo mandan M2 y la app.
- Las pruebas de contrato e integración corren solo en el CI (no hay Docker local).
- PRs contra `dev` de una sola responsabilidad y de hasta unas 1500 líneas con tests.
