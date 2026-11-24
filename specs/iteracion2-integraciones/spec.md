# Especificación de la Funcionalidad: Integraciones de M3 con M4, M5 y M6 (backend)

**Rama de la Funcionalidad**: a crear desde `dev` (propuesta: `docs/spec-integraciones-m5-m6`)

**Creada**: 2026-11-24

**Estado**: Borrador (sujeto a cambios según lo que se decida con M5 y M6 en #124)

**Entrada**: (corregida el 2026-11-24: M5 expone el endpoint de aceptar o rechazar y M6 los de viaje; M3 consume los de M6 como cliente HTTP; el aceptar o rechazar es de M5 y M3 no lo expone) Lo que falta en el backend de los issues #111 (ofertas de viaje con M5), #112 (ubicación y estado con M4) y #113 (puntajes). Referencia: contrato `docs/contract/openapi.yaml`, versión **2.0.0**, que ya define las operaciones y los errores. Los cambios en la base de datos (infra) son del grupo de Datos y seguridad; Backend plantea el resto: lógica, endpoints, servicios y el modelo de datos que hace falta.

## Alcance

Este spec es chico: el contrato 2.0.0 ya cerró casi todas las decisiones que los issues dejaban abiertas. Cubre **solo el backend**.

**En alcance:**

| # | Operación del contrato 2.0.0 | Quién la llama | Rol | Issue |
|---|---|---|---|---|
| 1 | `POST /conductores/{id_conductor}/solicitudes` (`crearSolicitudConductor`) | M5 | `servicio` | #111 |
| 2 | `POST /conductores/{id_conductor}/calificaciones` (`calificarConductor`) | M6 | `servicio` | #113 |

**Endpoints de otros módulos** (los crean y los mantienen ellos; M3 es solo cliente HTTP de los de M6):

| Módulo | Endpoint | Para qué lo usa M3 |
|---|---|---|
| M5 (solicitud y despacho) | Aceptar o rechazar viaje | Lo consume el conductor directo en M5. M3 no lo expone ni lo llama; cómo se entera M3 del resultado queda pendiente con M5 |
| M6 (viajes) | Finalización de viaje | Terminar el viaje del conductor |
| M6 (viajes) | Llegó al punto de retiro | Avisar que el conductor llegó al origen |
| M6 (viajes) | Cancelación de viaje | Cancelar el viaje en curso |
| M6 (viajes) | Calificación del viaje (el conductor califica al cliente) | Enviar la calificación que el conductor da al cliente |

Los contratos de esos endpoints todavía no están: M3 los consume detrás de puertos y se prueba con un M5 y un M6 simulados. A partir de las respuestas de M6, M3 decide qué hacer con el estado del conductor. Las integraciones HTTP reales van en las últimas PRs, cuando haya contratos; antes se cierran los endpoints de M3 contra puertos y simulados.

Además:

- Que `GET /conductores/{id_conductor}/solicitudes` devuelva los campos nuevos de la oferta que define el contrato 2.0.0 (`id_viaje`, `id_solicitud_m5`, `tipo_servicio`, `origen`, `destino`). Hoy la prueba de contrato que los exige queda en `xfail` (ver #111).
- Que el rol `servicio` sea la cuenta técnica compartida de M4, M5 y M6: lee lo que ya leía y suma solo estas dos escrituras. No se crean roles ni cuentas por módulo.
- Que `puntaje_promedio` y `cantidad_calificaciones` reflejen las calificaciones registradas.

**Fuera de alcance:**

- **Base de datos (grupo de Datos y seguridad):** migraciones, tablas y columnas, restricciones únicas y datos semilla. Este spec solo describe qué datos hacen falta (*Entidades clave*).
- **Seguridad (grupo de Datos y seguridad):** cuentas técnicas y credenciales de Keycloak, cómo obtiene el token cada módulo (*password grant* o *client credentials*), pasar a M4 la información de acceso y las validaciones de punta a punta de ese acceso (por ejemplo, que la cuenta de M4 lee y recibe `403` al escribir). Hay que abrirles un issue.
- **Aceptar o rechazar una oferta:** lo expone M5 y lo consume el conductor. Se retira de M3 la operación `POST /solicitudes/{id_solicitud}`.
- **Información de acceso para M4:** se ve más adelante con ese grupo. M3 no cambia nada para M4 (#112).
- **Los endpoints de M5 y M6** (los crean ellos): M3 solo los consume. Todavía no tienen contrato publicado; M3 queda preparado con puertos y pruebas con simulados, y la URL, la autenticación y el cuerpo reales se enchufan cuando los publiquen.
- **Comentario en la calificación:** no se recibe ni se guarda.
- **Calificación de un viaje cancelado:** no se contempla. M6 garantiza que el viaje está `COMPLETED`.
- **Renombrar `Solicitud` a `Oferta`:** el contrato 2.0.0 mantiene `Solicitud`.
- **Quién devuelve al conductor de `OCUPADO` a `DISPONIBLE`:** queda resuelto por el contrato 2.0.0 (lo pide el propio conductor con `PATCH /conductores/{id_conductor}/estado`). No se agrega ninguna operación de escritura para M4 ni M6.
- **Pantalla de oferta de viaje y de calificación** (Frontend) y pruebas de contrato e integración (Testing), salvo las pruebas del propio backend.

## Escenarios de Usuario y Pruebas *(obligatorio)*

### Historia 1 - M5 envía una oferta de viaje a un conductor (Prioridad: P1)

M5 elige un conductor candidato para un viaje y le manda la oferta. M3 la guarda como `PENDIENTE` y el conductor la ve en su lista de solicitudes.

**Por qué esta prioridad**: sin esto no existen ofertas: hoy solo se cargan directo en la base. Las historias 2 y 3 dependen de que haya ofertas.

**Prueba independiente**: con un token `servicio`, enviar una oferta a un conductor habilitado y `DISPONIBLE`, y listarla como ese conductor.

**Escenarios de aceptación**:

1. **Dado** un conductor habilitado (`APROBADA`) y `DISPONIBLE`, **cuando** M5 envía una oferta válida (con `id_solicitud_m5`, `id_viaje`, `tipo_servicio`, `origen`, `destino` y `vence_en`), **entonces** M3 responde `201` con la oferta en estado `PENDIENTE`, sin respuesta ni `hora_rta`, y aparece en `GET /conductores/{id_conductor}/solicitudes`.
2. **Dado** una oferta ya guardada, **cuando** M5 reenvía exactamente los mismos datos, **entonces** M3 responde `201` con la oferta existente y no crea otra.
3. **Dado** una oferta ya guardada, **cuando** llega otra con el mismo `id_solicitud_m5`, o con el mismo `id_viaje` para el mismo conductor, pero con datos distintos, **entonces** M3 responde `409 SOLICITUD_DUPLICADA` y no cambia nada.
4. **Dado** un conductor que no está habilitado o no está `DISPONIBLE`, **cuando** M5 le envía una oferta, **entonces** M3 responde `422 CONDUCTOR_NO_HABILITADO` y no guarda nada.
5. **Dado** un conductor que no existe, **cuando** M5 le envía una oferta, **entonces** M3 responde `404`.
6. **Dado** una oferta sin `id_viaje` (o sin otro campo obligatorio), con coordenadas fuera de rango, con un `tipo_servicio` desconocido o con un `vence_en` que ya pasó, **cuando** se envía, **entonces** M3 responde `422` (`400` si el cuerpo está mal formado) y no guarda nada.
7. **Dado** un token con rol `conductor` u `operador`, **cuando** intenta enviar una oferta, **entonces** M3 responde `403`; sin token o con token inválido, `401`.

---

### Historia 2 - Aceptar o rechazar una oferta deja de ser operación de M3 (Prioridad: P1)

El conductor acepta o rechaza la oferta en M5, que expone esa operación. M3 deja de ofrecerla: se retira `POST /solicitudes/{id_solicitud}` del contrato (versión 2.1.0) y del código. M3 sigue guardando y listando las ofertas.

**Por qué esta prioridad**: el contrato y el código de M3 hoy ofrecen una operación que le corresponde a M5. Corregirlo antes que nada evita que Frontend y otros módulos se integren con una ruta que va a desaparecer.

**Prueba independiente**: con el contrato 2.1.0, comprobar que la ruta ya no existe en el contrato ni en la API y que el listado de ofertas sigue igual.

**Escenarios de aceptación**:

1. **Dado** el contrato 2.1.0, **cuando** se revisa, **entonces** no contiene `POST /solicitudes/{id_solicitud}` (`responderSolicitud`) ni las respuestas y textos que solo usaba esa operación.
2. **Dado** la API, **cuando** se llama a `POST /solicitudes/{id_solicitud}`, **entonces** la ruta no existe (`404`).
3. **Dado** un conductor con ofertas, **cuando** consulta `GET /conductores/{id_conductor}/solicitudes`, **entonces** las ve como hasta ahora, incluido el estado `VENCIDA` calculado.
4. **Dado** la descripción del contrato, **cuando** se lee, **entonces** dice que aceptar o rechazar lo hace el conductor en M5.

---

### Historia 3 - M6 registra la calificación del conductor (Prioridad: P1)

Al terminar un viaje, el pasajero califica al conductor y M6 le avisa a M3, que registra el puntaje y actualiza el promedio del conductor.

**Por qué esta prioridad**: es lo que hace que `puntaje_promedio` y `cantidad_calificaciones` dejen de ser datos fijos.

**Prueba independiente**: con una oferta `ACEPTADO` de un conductor, enviar una calificación con token `servicio` y consultar al conductor.

**Escenarios de aceptación**:

1. **Dado** una oferta `ACEPTADO` del conductor para un `id_viaje`, **cuando** M6 envía `{ id_viaje, puntaje }` con puntaje entero de 1 a 5, **entonces** M3 responde `201` con la calificación (`id`, `id_viaje`, `id_conductor`, `puntaje`, `fecha`) y el conductor suma una calificación a su `cantidad_calificaciones` y recalcula su `puntaje_promedio`.
2. **Dado** un viaje ya calificado, **cuando** M6 reenvía el mismo `id_viaje` con el mismo `puntaje`, **entonces** M3 responde `201` con la calificación existente y no vuelve a sumar.
3. **Dado** un viaje ya calificado, **cuando** llega otro `puntaje` para ese `id_viaje`, **entonces** M3 responde `409 CALIFICACION_DUPLICADA` y el promedio no cambia.
4. **Dado** un `id_viaje` sin oferta `ACEPTADO` de ese conductor (no existe, está `PENDIENTE` o `RECHAZADO`, o es de otro conductor), **cuando** M6 envía la calificación, **entonces** M3 responde `404 NO_ENCONTRADO` y no guarda nada.
5. **Dado** un `puntaje` fuera de 1 a 5 o no entero, o un `id_viaje` ausente, **cuando** M6 lo envía, **entonces** M3 responde `422 DATOS_INVALIDOS` y no guarda nada.
6. **Dado** varias calificaciones distintas para el mismo conductor que llegan a la vez, **cuando** se procesan, **entonces** ninguna se pierde: `cantidad_calificaciones` y el promedio coinciden con la suma de todas.
7. **Dado** un token con rol `conductor` u `operador`, **cuando** intenta calificar, **entonces** M3 responde `403`; sin token o con token inválido, `401`.

---

### Historia 4 - M4 sigue leyendo estado y ubicación con la cuenta de servicio (Prioridad: P2)

M4 consume los endpoints de lectura que ya existen. En esta funcionalidad no se cambia nada para M4: solo se asegura que sumar las dos escrituras de M5 y M6 al rol `servicio` no le abre otras.

**Por qué esta prioridad**: no hay desarrollo nuevo para M4, pero el rol compartido puede romper la regla de solo lectura si se amplía mal.

**Prueba independiente**: con un token `servicio`, llamar a las lecturas de M4 y a una selección de escrituras.

**Escenarios de aceptación**:

1. **Dado** un token con rol `servicio`, **cuando** consulta el listado de conductores, un conductor, su estado o su ubicación, **entonces** la operación se permite, como hasta ahora.
2. **Dado** un token con rol `servicio`, **cuando** intenta cualquier otra escritura (cambiar el estado del conductor, aprobar o rechazar una habilitación, cargar documentación, crear un vehículo), **entonces** M3 responde `403`.

### Historia 5 - M3 consume los endpoints de viaje de M6 (Prioridad: P2)

Durante el viaje, el conductor avisa que llegó al punto de retiro, que finalizó el viaje, que lo cancela o califica al cliente. M3 llama al endpoint correspondiente de M6 y, según la respuesta, actualiza lo que le corresponde.

**Por qué esta prioridad**: sin esto el conductor no sale de `OCUPADO` por el flujo normal. Depende del contrato de M6, que todavía no está.

**Prueba independiente**: con un conductor `OCUPADO` por una oferta `ACEPTADO` y un M6 simulado, ejecutar cada acción y verificar el estado del conductor y qué se le envió a M6.

**Escenarios de aceptación**:

1. **Dado** un conductor `OCUPADO` con una oferta `ACEPTADO`, **cuando** informa que llegó al punto de retiro y M6 responde `200`, **entonces** M3 responde `200` y el estado del conductor no cambia.
2. **Dado** un conductor `OCUPADO`, **cuando** finaliza el viaje y M6 responde `200`, **entonces** el conductor vuelve a `DISPONIBLE`.
3. **Dado** un conductor `OCUPADO`, **cuando** cancela el viaje y M6 responde `200`, **entonces** el conductor vuelve a `DISPONIBLE`.
4. **Dado** un viaje finalizado, **cuando** el conductor califica al cliente y M6 responde `200`, **entonces** M3 responde `200`. M3 no guarda esa calificación.
5. **Dado** cualquiera de estas acciones, **cuando** M6 no responde en el plazo o devuelve un error, **entonces** M3 responde `502` y el estado del conductor no cambia.
6. **Dado** un conductor que no tiene un viaje aceptado, **cuando** intenta cualquiera de estas acciones, **entonces** M3 la rechaza sin llamar a M6.
7. **Dado** un conductor distinto del dueño del viaje, **cuando** intenta la acción, **entonces** M3 responde `403`.

---

## Casos Borde

- **M6 responde `200` pero M3 no puede guardar el cambio de estado:** el conductor queda como estaba y M3 responde error; M6 ya registró la acción y se acuerda con M6 cómo reintentar sin duplicar.
- **`id_viaje` repetido en otro conductor:** es válido. Dos conductores pueden recibir ofertas del mismo viaje; solo se rechaza repetirlo para el mismo conductor.
- **Calificación de un viaje aceptado por dos conductores:** solo cuenta para el conductor de la ruta; el otro no tiene oferta `ACEPTADO` y recibe `404`.
- **Id de conductor o de solicitud que no es UUID:** `400 SOLICITUD_INVALIDA`, como en el resto de la API.
- **Calificación que llega antes de que el viaje se confirme:** `404`; M6 reintenta si lo necesita.
- **Respuesta de una oferta con `hora_rta` del cliente:** se guarda tal cual; el vencimiento lo decide la hora del servidor, como hasta ahora.

## Requisitos *(obligatorio)*

### Requisitos Funcionales

**Oferta de viaje (M5 → M3)**

- **FR-001**: M3 MUST aceptar una oferta de viaje enviada por un token con rol `servicio` para un conductor, con `id_solicitud_m5`, `id_viaje`, `tipo_servicio`, `origen`, `destino` y `vence_en`, todos obligatorios, y guardarla como `PENDIENTE`.
- **FR-002**: `id_viaje` MUST ser obligatorio en toda oferta, en lo que se recibe, en lo que se guarda y en lo que se devuelve.
- **FR-003**: M3 MUST rechazar con `422 CONDUCTOR_NO_HABILITADO` una oferta para un conductor sin habilitación `APROBADA` o que no esté `DISPONIBLE`, y con `404` si el conductor no existe.
- **FR-004**: M3 MUST validar la oferta: coordenadas dentro de rango (latitud de −90 a 90, longitud de −180 a 180), dirección de hasta 300 caracteres, `tipo_servicio` válido y `vence_en` posterior a la hora del servidor; si no, `422`.
- **FR-005**: M3 MUST evitar ofertas duplicadas: una oferta con el mismo `id_solicitud_m5`, o con el mismo `id_viaje` para el mismo conductor, y datos distintos, responde `409 SOLICITUD_DUPLICADA`; un reenvío con los mismos datos responde `201` con la oferta existente y no crea otra. El reenvío de dos pedidos simultáneos crea una sola oferta.
- **FR-006**: `GET /conductores/{id_conductor}/solicitudes` MUST devolver, para cada oferta, `id_viaje`, `id_solicitud_m5`, `tipo_servicio`, `origen` y `destino`, además de los campos que ya devuelve.
- **FR-007**: La operación de enviar una oferta MUST estar reservada al rol `servicio`: `conductor` y `operador` reciben `403`.

**Aceptar o rechazar (es de M5)**

- **FR-008**: M3 MUST NOT exponer ninguna operación para aceptar o rechazar una oferta: `POST /solicitudes/{id_solicitud}` se retira del contrato y del código, junto con su caso de uso, sus pruebas y los errores que solo usaba.
- **FR-009**: `GET /conductores/{id_conductor}/solicitudes` MUST seguir funcionando, incluido el estado `VENCIDA` calculado.
- **FR-010**: Cómo una oferta pasa a `ACEPTADO` o `RECHAZADO` y el conductor a `OCUPADO` cuando responde en M5 queda **pendiente de acordar con M5**. Mientras tanto M3 no hace esa transición; las ofertas `ACEPTADO` de las pruebas se cargan directo.
- **FR-015**: M3 MUST aislar el acceso a M6 detrás de un punto reemplazable, para probarlo con un simulado. El adaptador HTTP real se agrega al final, cuando M6 publique su contrato (URL, autenticación, cuerpo).

**Viaje en curso (M3 → M6)**

- **FR-015a**: M3 MUST ofrecer al conductor las acciones de llegada al punto de retiro, finalización y cancelación del viaje, y la calificación del cliente, y ejecutar cada una llamando al endpoint de M6 que corresponde.
- **FR-015b**: M3 MUST permitir esas acciones solo al conductor dueño de un viaje aceptado (oferta `ACEPTADO` y conductor `OCUPADO`) y al operador; el rol `servicio` recibe `403`. Sin viaje aceptado, no llama a M6.
- **FR-015c**: Con el `200` de M6 a la finalización o a la cancelación, M3 MUST devolver al conductor a `DISPONIBLE`. Con la llegada al punto de retiro y la calificación del cliente, el estado no cambia.
- **FR-015d**: Si M6 no responde en el plazo o devuelve un error, M3 MUST responder `502`, no cambiar el estado del conductor y no reintentar automáticamente.
- **FR-015e**: M3 MUST NOT guardar la calificación que el conductor da al cliente.

**Calificación (M6 → M3)**

- **FR-016**: M3 MUST registrar una calificación enviada por un token con rol `servicio` con `id_viaje` y `puntaje` entero de 1 a 5, y devolver `201` con `id`, `id_viaje`, `id_conductor`, `puntaje` y `fecha`.
- **FR-017**: M3 MUST guardar cada calificación con su `id_viaje`, y sumar su puntaje y una unidad a la cantidad del conductor en la misma operación que la guarda.
- **FR-018**: M3 MUST verificar que exista una oferta `ACEPTADO` de ese conductor para ese `id_viaje`; si no, `404 NO_ENCONTRADO`.
- **FR-019**: Un mismo `id_viaje` MUST contarse una sola vez: un reenvío con el mismo `puntaje` responde `201` con la calificación existente sin sumar de nuevo; con otro `puntaje`, `409 CALIFICACION_DUPLICADA`.
- **FR-020**: M3 MUST rechazar con `422 DATOS_INVALIDOS` un `puntaje` fuera de 1 a 5 o no entero, o un `id_viaje` ausente o que no es UUID.
- **FR-021**: Varias calificaciones simultáneas para un mismo conductor MUST registrarse todas, sin perder ni duplicar sumas.
- **FR-022**: El rol `servicio` es el único habilitado para calificar: `conductor` y `operador` reciben `403`.
- **FR-023**: M3 MUST NOT recibir ni guardar un comentario de la calificación.

**Rol `servicio` y acceso**

- **FR-024**: El rol `servicio` MUST seguir leyendo conductores, vehículos, estado y ubicación, y MUST escribir únicamente en las operaciones de los FR-001 y FR-016.
- **FR-025**: Las operaciones nuevas MUST responder `401` sin token o con token inválido, y `400 SOLICITUD_INVALIDA` si un id del path no es UUID.
- **FR-026**: M3 MUST NOT exponer ninguna operación para M4 ni para M6 que escriba el estado del conductor; el conductor vuelve a `DISPONIBLE` con `PATCH /conductores/{id_conductor}/estado` o al finalizar o cancelar su viaje por M3 (FR-015c).

### Entidades Clave

- **Solicitud (oferta de viaje)**: oferta que M5 envía a un conductor. Pasa de `PENDIENTE` a `ACEPTADO` o `RECHAZADO`, o se considera `VENCIDA` si pasa `vence_en`. Datos: id propio de M3, conductor, `id_viaje` (obligatorio), `id_solicitud_m5`, tipo de servicio, origen y destino (latitud, longitud, dirección opcional), `vence_en`, respuesta y `hora_rta`. Es única por `id_solicitud_m5` y por par (conductor, `id_viaje`).
- **Calificación**: puntaje de 1 a 5 que recibe un conductor por un viaje. Datos: id propio, conductor, `id_viaje`, puntaje y fecha. Es única por `id_viaje`. Es lo que evita contar dos veces el mismo viaje.
- **Conductor**: ya tiene `suma_puntajes` y `cantidad_calificaciones`; el promedio se calcula con ellos. Recibe los puntajes nuevos y puede quedar `OCUPADO` cuando M5 confirma una aceptación.
- **Llamada a M5 / M6**: pedido síncrono de M3 a otro módulo. Resultado posible: `200`, no validado o no disponible. No se guarda; solo decide si el cambio se persiste.

## Criterios de Éxito *(obligatorio)*

### Resultados Medibles

- **SC-001**: M5 puede enviar una oferta y el conductor la ve en su lista en menos de 1 segundo, sin cargar nada directo en la base.
- **SC-002a**: Ante cualquier falla de M6 en una acción del viaje, el 100 % de los casos deja al conductor en el estado que tenía.
- **SC-003**: Enviar la misma oferta o la misma calificación 10 veces, también en simultáneo, deja exactamente un registro.
- **SC-004**: Con 20 calificaciones simultáneas distintas para un conductor, `cantidad_calificaciones` y el promedio coinciden con las 20 sumadas.
- **SC-005**: La prueba de contrato de las ofertas de M5 deja de ser `xfail` y pasa, y las tres operaciones nuevas coinciden con el contrato 2.0.0 (paridad de rutas, códigos y esquemas).
- **SC-006**: Un token `servicio` obtiene `403` en el 100 % de las escrituras que no son enviar una oferta o calificar.

## Dependencias con otros grupos

- **Datos y seguridad (DB):** migración (reversible) con los campos nuevos de la oferta (`id_solicitud_m5`, `tipo_servicio`, origen y destino) e `id_viaje` obligatorio; tabla de calificaciones con unicidad por `id_viaje`; restricciones únicas de la oferta (por `id_solicitud_m5` y por conductor e `id_viaje`); datos semilla actualizados. Backend entrega el modelo de datos que necesita (*Entidades clave*) y la migración sigue la convención de `0003`.
- **Datos y seguridad (acceso):** issue por abrir para: cuenta técnica `servicio` compartida, método para obtener el token (*password grant* en `start-dev` frente a *client credentials*), información de acceso para M4 y verificación de punta a punta de ese acceso.
- **M5:** contrato del endpoint «Aceptar o rechazar viaje» y cómo se entera M3 del resultado (aviso de M5 a M3, consulta de M3 a M5 u otra forma), para poder pasar la oferta a `ACEPTADO` y al conductor a `OCUPADO`. Hasta entonces, no se implementa.
- **M6 (endpoints que consume M3):** contratos de finalización, llegada al punto de retiro, cancelación y calificación del cliente, y la URL del servicio.
- **Contrato de M3:** la **primera PR** sube el contrato a 2.1.0: retira `POST /solicitudes/{id_solicitud}` y suma las acciones del viaje (FR-015a). Lo usa el frontend (`frontend/`), que hoy responde ofertas contra M3: esa pantalla queda sin la operación hasta que se defina con M5.
- **M6 (calificación recibida):** confirmar que llama a `POST /conductores/{id_conductor}/calificaciones` con el mismo `id_viaje` que M5 le dio a M3 en la oferta. Los pedidos a otros grupos van por issue o comentario de PR, no por archivos versionados.
- **Testing:** pruebas de contrato e integración de las tres operaciones, incluida la que cierra el `xfail` de #111.

## Supuestos

- El contrato 2.0.0 es la fuente de verdad. Si M5 o M6 piden un cambio, se hace un contrato nuevo (no se resuelve en este spec).
- El rol `servicio` es una sola cuenta compartida por M4, M5 y M6: M3 no distingue qué módulo llama. No hace falta `servicio.m5` ni `servicio.m6`.
- Los ids son UUID v4 (refactor ya integrado en `dev`).
- «Mismos datos» en un reenvío significa que coinciden todos los campos del pedido (`id_solicitud_m5`, `id_viaje`, `tipo_servicio`, `origen`, `destino` y `vence_en`).
- Un `vence_en` que ya pasó se rechaza con `422`: no tiene sentido guardar una oferta ya vencida.
- M3 no valida que el conductor tenga un vehículo con el `tipo_servicio` de la oferta: M5 elige a los candidatos.
- Con varias ofertas `PENDIENTE` del mismo conductor, M3 no las cancela al aceptar una; lo que pase con las demás lo decide M5 al validar.
- Las acciones del viaje las dispara la app del conductor contra M3, y M3 las reenvía a M6.
- El plazo de espera a M6 es de 2 segundos y es fijo; la URL y la autenticación se configuran por variables de entorno, sin secretos en el repositorio.
- Las pruebas del backend usan un M5 simulado; las de contrato e integración corren solo en el CI (no hay Docker local).
- Trabajo en PRs chicas contra `dev`, con el test primero y en este orden: (1) contrato 2.1.0 y retiro de `responderSolicitud`, (2) oferta de viaje, (3) calificación recibida, (4) acciones del viaje contra un puerto de M6 simulado, (5) adaptador HTTP de M6 y (6) lo pendiente con M5, ambos cuando haya contratos.
