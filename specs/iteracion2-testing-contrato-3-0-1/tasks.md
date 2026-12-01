# Tareas: Cierre de la verificación del contrato 3.0.1

**Entrada**: Diseño en `specs/iteracion2-testing-contrato-3-0-1/`

**Requisitos previos**: `plan.md`, `spec.md`, `research.md`, `data-model.md`, `contracts/`, `quickstart.md`

**Límite**: 14 tareas en 4 acciones, con un máximo de 5 tareas por acción.

**Rama**: `test/cobertura-contrato-3-0-1`

**Base**: `dev` (contrato `3.0.1`, migraciones `0002`–`0004` y seed integrados). Abrir PR contra `dev` y no mergear sin CI verde.

**TDD**: cada tarea Red se escribe y se confirma fallando antes de tocar el contrato, la configuración o el código que la hace pasar. El Green es mínimo. No se modifica una prueba para ocultar un fallo: si el defecto es de Backend o de Frontend, se reporta con su test Red en el grupo que corresponda.

**Convención**: `- [ ] TNNN [USn] Descripción concreta con rutas`

**IDs**: T901–T914, libres en `specs/` (T8xx lo usa `iteracion2-integraciones`).

---

## Acción 1 — Contrato 3.0.1: conjunto exacto, errores y ejemplos

**Entrega**: el contrato y el código exponen exactamente las 19 operaciones de `3.0.1`, con ejemplos completos y códigos de error verificables.

**Job de CI**: `contrato`.

**Antes de empezar**: `backend/tests/contrato/test_openapi_ejemplos.py` ya declara 19 operaciones y `CODIGOS_POR_ESTADO`; falta el conjunto exacto, `ACCESO_PROHIBIDO` y la validación de respuestas reales.

- [x] T901 [US1] Red: agregar en `backend/tests/contrato/test_openapi_ejemplos.py` una prueba que cargue `docs/contract/openapi.yaml`, enumere todos los `paths` y métodos y afirme que el conjunto es **exactamente** el de las 19 operaciones de `OPERACIONES_EN_ALCANCE`. Verificar también `info.version == "3.0.1"` y que no existan `POST /solicitudes` ni `POST /solicitudes/{id_solicitud}`. Ejecutar y registrar el fallo.
- [x] T902 [US1] Red: agregar pruebas de catálogo y ejemplos: `CODIGOS_POR_ESTADO` debe incluir `ACCESO_PROHIBIDO`; cada operación con cuerpo debe tener ejemplo de petición; cada 2xx debe tener ejemplo de respuesta; ningún ejemplo puede usar un código ausente del catálogo; el `PATCH /conductores/{id_conductor}/estado` debe tener un ejemplo con `OCUPADO`. Ejecutar y registrar los fallos.
- [x] T903 [US1] Green: ajustar `docs/contract/openapi.yaml` hasta que T901 y T902 pasen: ejemplo con `OCUPADO` en el `PATCH`, ejemplos faltantes de las tres operaciones nuevas y códigos/descripciones coherentes. No cambiar reglas de negocio ni rutas. Ejecutar `uv run pytest tests/contrato -q` desde `backend/`.
- [x] T904 [US1] Red→Green: extender la validación con `openapi-core` para que las respuestas **reales** de `recibirOfertas`, `calificarConductor` y `calificarCliente` se validen contra el esquema del YAML, además de los ejemplos. Usar `TestClient` y los dobles/seed existentes; fallar si alguna respuesta no valida.
- [x] T905 [US1] Paridad: actualizar `backend/tests/api/test_paridad_rutas.py` para afirmar los 19 pares y `operationId` exactos, y que `POST /api/v1/solicitudes` y `POST /api/v1/solicitudes/{id}` responden `404`. Confirmar en `backend/tests/api/test_main.py` que la versión de `crear_app()` coincide con la del contrato.

**Criterio independiente**: `uv run pytest tests/contrato tests/api/test_paridad_rutas.py tests/api/test_main.py -q` pasa sin Docker y falla si se agrega, retira o desincroniza una operación.

---

## Acción 2 — Integración HTTP → PostgreSQL

**Entrega**: las operaciones nuevas de escritura se ejercitan por HTTP contra PostgreSQL real, con persistencia, idempotencia y atomicidad comprobadas.

**Job de CI**: `test`.

**Antes de empezar**: los tests de repositorio (`test_sql_solicitudes.py`, `test_sql_calificaciones.py`) ya cubren SQL aislado; lo que falta es el recorrido completo con casos de uso y unidad de trabajo.

- [ ] T906 [US2] Red: agregar `backend/tests/integracion/solicitudes/test_ofertas_pg.py`. Contra PostgreSQL real y HTTP: lote válido → `200` con `ofertas_recibidas` y todas las ofertas `PENDIENTE` visibles en `GET /conductores/{id}/solicitudes`; reenvío idéntico → sin filas nuevas; mismo `oferta_id` con otros datos → `409 SOLICITUD_DUPLICADA`; lote nuevo vencido → `422 DATOS_INVALIDOS`; conductor inexistente → `404`; lote con una oferta inválida → ninguna fila persistida. Ejecutar y registrar el fallo si lo hay.
- [ ] T907 [US2] Red→Green: agregar `backend/tests/integracion/calificaciones/test_calificaciones_pg.py` para `POST /conductores/{id}/calificaciones`: `201`, fila persistida, `suma_puntajes`/`cantidad_calificaciones` actualizados una sola vez, `puntaje_promedio` con dos decimales, reenvío idéntico `201`, otro puntaje `409 CALIFICACION_DUPLICADA` sin tocar totales, puntaje fuera de 1–5 `422` y conductor inexistente `404`.
- [ ] T908 [US2] Red→Green: extender el mismo archivo para `POST /conductores/{id}/calificaciones-cliente`: `201` del propio conductor y del operador, persistencia de `puntaje_cli` y `comentario_cli`, unicidad por `(id_conductor, id_viaje)`, reenvío idéntico `201`, otro puntaje o comentario `409`, conductor ajeno `403 ACCESO_PROHIBIDO` y comentario de más de 500 caracteres `422`.

**Criterio independiente**: `uv run pytest tests/integracion/solicitudes tests/integracion/calificaciones -q` pasa con PostgreSQL real y no deja filas residuales entre pruebas.

**No se incluye**: nuevas pruebas unitarias de calificaciones, ofertas u `OCUPADO`. La #128 y la #129 ya las cubren en `test_calificar_conductor.py`, `test_calificar_cliente.py`, `test_recibir_ofertas.py`, `test_calificacion.py` y `test_disponibilidad.py`, y la #129 ya agregó los casos PostgreSQL de `OCUPADO` en `test_estado_conductor_pg.py`. Repetirlas no aporta cobertura.

---

## Acción 3 — Concurrencia

**Entrega**: dos peticiones simultáneas no duplican ofertas ni calificaciones y no pierden cambios de estado.

**Job de CI**: `test`.

**Antes de empezar**: usar los patrones de `backend/tests/integracion/concurrencia/` (barrera de inicio, clientes independientes, sin `sleep` para inducir carreras).

- [ ] T909 [US3] Red: agregar `backend/tests/integracion/concurrencia/test_ofertas_concurrentes.py`. Dos lotes idénticos en paralelo → ambos `200` y una sola fila por `oferta_id`; dos lotes con el mismo `oferta_id` y datos distintos → `200` + `409 SOLICITUD_DUPLICADA`. Repetir la prueba para comprobar determinismo.
- [ ] T910 [US3] Red→Green: agregar `backend/tests/integracion/concurrencia/test_calificaciones_concurrentes.py`. Dos calificaciones simultáneas del mismo `id_viaje`: con el mismo puntaje, ambas `201` y totales actualizados una sola vez; con puntajes distintos, una `201` y otra `409`. Verificar en la base que hay una única fila.
- [ ] T911 [US3] Red→Green: agregar `backend/tests/integracion/concurrencia/test_estado_concurrente.py`. Dos `PATCH /estado` simultáneos (por ejemplo `OCUPADO` y `DISPONIBLE`) y un `PATCH` junto con una calificación: ningún cambio confirmado se pierde y el estado final es un valor válido del contrato, nunca una combinación imposible.

**Criterio independiente**: las tres pruebas pasan repetidamente bajo PostgreSQL real y no dependen del orden de planificación.

---

## Acción 4 — E2E con Keycloak y Compose

**Entrega**: el camino feliz de `servicio` y `conductor` y las denegaciones por rol se demuestran con tokens reales.

**Job de CI**: `entorno`.

**Antes de empezar**: `backend/tests/e2e/test_roles_servicio.py` ya verifica lecturas del servicio y `403` en escrituras de operador. Falta el camino feliz de las operaciones nuevas.

- [ ] T912 [US4] Red: agregar `backend/tests/e2e/test_flujo_servicio.py`. Con token real de `servicio`: enviar un lote por `POST /solicitudes/ofertas/lotes` (`200`), leer `GET /conductores/{id}/estado` y `/ubicacion`, registrar una calificación al conductor (`201`) y repetir el envío idéntico. Verificar que no se dupliquen ofertas ni calificaciones.
- [ ] T913 [US4] Red→Green: agregar `backend/tests/e2e/test_flujo_conductor.py`. Con token real de conductor: `DISPONIBLE → OCUPADO` por `PATCH /estado` (`200`), repetir `OCUPADO` (`200` idempotente), `409` desde `CONECTADO`, y registrar su calificación al cliente (`201`).
- [ ] T914 [US4] Red→Green: extender la matriz de roles: conductor y operador reciben `403 SIN_PERMISOS` en `POST /solicitudes/ofertas/lotes` y `POST /conductores/{id}/calificaciones`; `servicio` recibe `403` en `PATCH /estado` y en `calificaciones-cliente`. Comprobar que ningún rechazo deja datos nuevos.

**Criterio independiente**: `uv run pytest tests/e2e -q` pasa con el Compose levantado y sin tests omitidos.

---

## Fuera de esta suite — ajuste del frontend

La pantalla `/solicitudes` y `frontend/src/lib/api.ts` todavía invocan `POST /solicitudes/{id_solicitud}`, operación retirada. El cambio funcional y sus pruebas corresponden al grupo Frontend:

- quitar `responderSolicitud` del cliente de API;
- dejar la pantalla como informativa (la aceptación se hace en M5);
- informar `OCUPADO` con `PATCH /conductores/{id}/estado` cuando corresponda;
- agregar una prueba que compare las rutas del cliente con `docs/contract/openapi.yaml`.

Testing lo registra como dependencia y no lo implementa. La API que la app usará queda cubierta por la Acción 4 (E2E) y la Acción 2 (integración PostgreSQL).

---

## Orden de ejecución

1. Acción 1 (contrato) — no requiere Docker y desbloquea la definición exacta.
2. Acción 2 (integración) — requiere PostgreSQL.
3. Acción 3 (concurrencia) — requiere PostgreSQL y la Acción 2 estable.
4. Acción 4 (E2E) — requiere Compose y Keycloak.

## Definición de terminado

- Las 14 tareas están marcadas o justificadas como no aplicables.
- CI verde en `contrato`, `test` y `entorno`, sin tests omitidos.
- Ninguna prueba modifica reglas de negocio, esquemas ni migraciones.
- No se agregaron jobs nuevos a `.github/workflows/ci.yml`.
- El defecto del frontend quedó reportado al grupo Frontend como dependencia.
