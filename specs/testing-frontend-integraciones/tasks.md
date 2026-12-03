# Tareas: tests de frontend pendientes y verificación de las integraciones reales

**Entrada**: issues #170 (primero) y #168 (segundo).

**Requisitos previos**: `frontend/package.json` con Vitest 5, Testing Library y cobertura V8; `frontend/src/lib/api.ts`, `api.m5.ts`, `api.m6.ts`, `credencialM5.ts`, `accionesViaje.ts`; `frontend/src/app/viaje/page.tsx` y `page.test.tsx`; `frontend/src/components/ViajeEnCurso.tsx` y su test; `docs/integraciones/m4-avisos.md` y `docs/integraciones/ubicacion-simulada.md`.

**Límite**: 33 tareas en 9 acciones, con un máximo de 5 tareas por acción.

**Rama**: `test/correccion-issues`.

**Base**: `dev` en `5a12aa6`. Abrir PR contra `dev` y no mergear sin CI verde.

**TDD**: cada tarea Red se escribe y se confirma fallando antes de tocar el código que la hace pasar. El Green es mínimo. No se modifica una prueba para ocultar un fallo: si el defecto es de Frontend, Backend, M4, M5 o M6, se reporta con su test Red en el grupo que corresponda.

**Convención**: `- [ ] TNNN [USn] Descripción concreta con rutas`

**IDs**: T915–T947, libres en `specs/` (T901–T914 los usa `iteracion2-testing-contrato-3-0-1`; T8xx, `iteracion2-integraciones`).

**Historias**:

- **US1** — tests de frontend de las acciones del viaje y de los clientes HTTP (#170, puntos 1–3).
- **US2** — tests de frontend de las pantallas de calificación y del bloqueo (#170, puntos 4–5).
- **US3** — tests de la correlación de `/viaje` (#170, punto 6).
- **US4** — supuestos confirmados con M5 (#168).
- **US5** — supuestos confirmados con M6 (#168).
- **US6** — supuestos confirmados con M4 (#168).
- **US7** — corrida de punta a punta de los seis escenarios (#168).

---

## PR 1 — Frontend: defensas de las acciones del viaje

**Entrega**: `page.test.tsx` cubre las validaciones de `ejecutarAccionViaje` que hoy no tienen prueba.

**Job de CI**: `frontend`.

**Antes de empezar**: `frontend/src/app/viaje/page.test.tsx` prueba el camino feliz. `ejecutarAccionViaje` es privada en `page.tsx:177`; se ejercita por las props del componente o exportándola solo para el test.

- [x] T915 [US1] Red: en `frontend/src/app/viaje/page.test.tsx`, un motivo fuera de `motivosCancelacionConductor` y `CLIENT_NO_SHOW` desde `PENDING_ARRIVAL` se rechazan con el mensaje de validación y **no** llaman a `completarViaje` ni a `cancelarViaje` de M6.
- [x] T916 [US1] Red: coordenadas inválidas (`NaN`, fuera de rango, `string`) en la finalización se rechazan sin llamar a `completarViaje`.
- [x] T917 [US1] Red: la llegada es idempotente cuando M6 ya está en `DRIVER_ARRIVED` (no llama a `registrarLlegada`), y `CLIENT_NO_SHOW` solo se ofrece en `DRIVER_ARRIVED`.
- [x] T918 [US1] Red: `OFERTA_NO_VERIFICADA` en una acción no llega a M6.

**Criterio independiente**: `npm test -- src/app/viaje/page.test.tsx` pasa y cada caso falla si se quita la guarda correspondiente.

---

## PR 2 — Frontend: clientes HTTP y credencial de M5

**Entrega**: los clientes traducen timeouts, respuestas inconsistentes y `Retry-After` sin depender de mocks de página.

**Job de CI**: `frontend`.

**Antes de empezar**: `api.test.ts`, `api.m6.test.ts` y `credencialM5.test.ts` existen y cubren el camino feliz; faltan estos casos de borde.

- [x] T919 [US1] Red: en `frontend/src/lib/api.test.ts`, timeout de `pedir` (`TIEMPO_AGOTADO` con `vi.advanceTimersByTime(10_000)`) y `RESPUESTA_INCONSISTENTE` cuando el 200 no es JSON.
- [x] T920 [US1] Red: propagación de `Retry-After` en `leerError` (`api.ts:129`), `leerErrorM6` (`api.m6.ts:221`) y `listarConductores` (`api.ts:46`): un `429` con `Retry-After: 30` define `reintentarDesde`.
- [x] T921 [US1] Red: en `frontend/src/lib/credencialM5.test.ts`, `M5_CREDENCIAL_TIEMPO_AGOTADO`, `fetch` que rechaza (`M5_CREDENCIAL_FALLIDA`), renovación al vencer con `vi.setSystemTime`, cambio de clave de caché y `M5_RESPUESTA_INVALIDA` (JSON inválido o sin `access_token`).

**Criterio independiente**: `npm test -- src/lib/api.test.ts src/lib/api.m6.test.ts src/lib/credencialM5.test.ts` pasa.

---

## PR 3 — Frontend: formulario de calificación y bloqueo

**Entrega**: la calificación real queda cubierta en sus bordes y el bloqueo posterior a un resultado incierto tiene una prueba que lo defiende.

**Job de CI**: `frontend`.

**Antes de empezar**: `ViajeEnCurso.test.tsx` prueba la calificación de forma indirecta desde la página; el corte de 500 puntos de código está en `ViajeEnCurso.tsx:349` y el `fieldset` se deshabilita en `:653`.

- [x] T922 [US2] Red: el corte a 500 puntos de código en el cliente, en modo real (`"👍".repeat(501)`), no llama a `calificarClienteReal`.
- [x] T923 [US2] Red: `datos === null` en la acción, y respuesta de M3 con `comentario_cli: null` sin comentario enviado.
- [x] T924 [US2] Red: un caso con `modoSimulado={false}` y `estado_m6: "COMPLETED"` que cubra conflicto, bloqueo y reenvío (hoy todo se prueba de forma indirecta desde la página).
- [x] T925 [US2] Red: `calificacionIncierta` y `bloqueoCalificacionHasta` bloquean el formulario; el test "permite reenviar los mismos datos" debe fallar si se quita el `disabled` del `fieldset`.

**Criterio independiente**: `npm test -- src/components/ViajeEnCurso.test.tsx` pasa y T925 falla al quitar el `disabled`.

---

## PR 4 — Frontend: correlación de `/viaje`

**Entrega**: la correlación entre la oferta aceptada y el viaje de M6 tiene una prueba que refleja lo que realmente hace.

**Job de CI**: `frontend`.

**Antes de empezar**: la correlación se decide en `page.tsx:123` y `page.tsx:396`; el test de "recarga" actual no ejercita ese camino.

- [x] T926 [US3] Red: la rama `aceptada.oferta_id !== oferta` (con `uid(102)` y `oferta: uid(101)`) muestra la alerta y **no** llama a `buscarViajePorSolicitud`.
- [x] T927 [US3] Refactor: eliminar o renombrar el test de "recarga" de `page.test.tsx`, que llama a `Page()` dos veces con el mismo objeto, a "la correlación depende solo del query `oferta`".

**Criterio independiente**: `npm test -- src/app/viaje/page.test.tsx` pasa y el test de T926 falla si se invierte la condición.

---

## PR 5 — M5: ofertas y credencial de servicio

**Entrega**: los supuestos de M5 quedan confirmados o corregidos, con evidencia en `docs/integraciones/verificacion-conjunta.md`.

**Job de CI**: ninguno; corrida manual contra el entorno conjunto. Lo automatizable se agrega a `api.m5.test.ts` y `ListadoSolicitudes.test.tsx`.

**Antes de empezar**: `frontend/src/lib/api.m5.ts` y `ListadoSolicitudes.tsx` clasifican los errores con mocks; falta el contraste con M5 real y la credencial `grupo-15`.

- [ ] T928 [US4] Verificar con la credencial de servicio (`grupo-15`) que M5 valida que `conductor_id` sea el destinatario de la oferta; registrar request, response y conclusión.
- [ ] T929 [US4] `POST /ofertas/{oferta_id}/responder`: `200` con `repetida` verdadero y falso; `409` (`ya_asignada`, `solicitud_cancelada`, `ya_aceptada`) y `410` (`oferta_no_vigente`). Agregar los códigos reales a los tests de `api.m5.ts` y `ListadoSolicitudes.tsx` si difieren de los mocks.
- [ ] T930 [US4] `GET /conductores/{id}/ofertas?estado=aceptada`: que exista, devuelva un arreglo y el permiso de la cuenta de servicio alcance; confirmar el prefijo `/api/v1` y la URL real del entorno.

**Criterio independiente**: los tres puntos quedan con evidencia fechada en el runbook y los tests de frontend pasan con los códigos reales.

---

## PR 6 — M6: viajes, idempotencia y tarifa

**Entrega**: los supuestos de M6 quedan confirmados o corregidos, con evidencia en el runbook.

**Job de CI**: ninguno; corrida manual contra el entorno conjunto.

**Antes de empezar**: `frontend/src/lib/api.m6.ts` ya expone `listarViajes`, `obtenerViaje`, `buscarViajePorSolicitud`, `registrarLlegada`, `iniciarViaje`, `completarViaje` y `cancelarViaje`, pero solo se probó con mocks.

- [ ] T931 [US5] Confirmar que el `requestId` del viaje es **igual** al `solicitud_id` de M3, que es el supuesto de la correlación.
- [ ] T932 [US5] `GET /trips` con token de conductor: que liste solo sus viajes, el filtro `state`, la paginación y el límite de 120 pedidos por minuto.
- [ ] T933 [US5] `arrived`, `cancel` y `complete` con `Idempotency-Key` e `If-Match`: reintentos, `IDEMPOTENCY_KEY_REUSED`, `REQUEST_IN_PROGRESS` y qué pasa con la misma clave y otro cuerpo.
- [ ] T934 [US5] `complete` con `finalLatitude` y `finalLongitude` (4.1.0): cálculo de distancia y tarifa, coordenadas lejanas del destino y si hay algún tope (#163, punto 5).
- [ ] T935 [US5] Inicio con QR (`start`): entropía del token y cómo lo obtiene la app (hoy diferido). Publicación de `trip.created`, `trip.completed` y `trip.cancelled` en `m6.events` (#166).

**Criterio independiente**: los cinco puntos quedan con evidencia fechada en el runbook y con los supuestos marcados como confirmados o corregidos.

---

## PR 7 — M4: disponibilidad, ubicación y outbox

**Entrega**: los supuestos de M4 quedan confirmados o corregidos, con evidencia en el runbook.

**Job de CI**: ninguno; corrida manual contra el entorno conjunto.

**Antes de empezar**: `backend/app/api/integracion_m4.py` y `backend/app/infraestructura/m4/cliente_http.py` implementan el outbox y el envío; `docs/integraciones/m4-avisos.md` y `ubicacion-simulada.md` describen el flujo esperado.

- [ ] T936 [US6] Confirmar la URL del entorno conjunto y que la identidad `grupo-15` (rol `conductores-be`) sea la que M4 espera.
- [ ] T937 [US6] `PUT /conductores/{id}/estado-operativo` y `/ubicacion`: respuestas `200`, `201`, `409` (dato ya existente o más nuevo) y `404` de la ubicación sin estado previo (M3 reencola el estado).
- [ ] T938 [US6] TTL de 30 s de la ubicación: el movimiento simulado cada 5 s alcanza; acordar con M4 si M3 debe reenviar periódicamente fuera de la simulación.
- [ ] T939 [US6] Reintentos con el mismo `event_id` y timestamp; que el outbox no acumule una fila por conductor cada pocos segundos y que la purga cada 5 minutos funcione.
- [ ] T940 [US6] Corregir el OpenAPI de M4, desactualizado respecto del flujo M4 → M3 (T004 y T028), o registrar el desfase como dependencia con M4.

**Criterio independiente**: los cinco puntos quedan con evidencia fechada y con el desfase del OpenAPI resuelto o reportado.

---

## PR 8 — E2E: escenarios 1 a 3

**Entrega**: los tres primeros escenarios de punta a punta corren contra el entorno conjunto.

**Job de CI**: `entorno` solo cubre M3 con Compose local; estos escenarios son manuales contra el entorno conjunto.

**Antes de empezar**: el conductor del seed y los tokens reales ya se usan en `backend/tests/e2e/`; el entorno conjunto agrega M4, M5 y M6.

- [x] T941 [US7] Escenario 1: login del conductor del seed, `CONECTADO`, `DISPONIBLE` y ubicación simulada llegando a M4.
- [x] T942 [US7] Escenario 2: M5 ofrece, el conductor acepta, M3 pasa a `OCUPADO` y M4 lo recibe.
- [x] T943 [US7] Escenario 3: M6 crea el viaje y se registra la llegada, la cancelación o la finalización.

**Criterio independiente**: los tres escenarios quedan registrados con request, response y estado final observable.

**Corrida**: 2026-12-03, entorno conjunto. Evidencia en
[`docs/integraciones/verificacion-conjunta.md`](../../docs/integraciones/verificacion-conjunta.md#pr-8--e2e-escenarios-1-a-3).

---

## PR 9 — E2E: escenarios 4 a 6 y cierre

**Entrega**: la corrida completa de los seis escenarios y el documento de resultados.

**Job de CI**: ninguno; corrida manual documentada.

**Antes de empezar**: PR 8 estable; el escenario 4 depende de #166.

- [x] T944 [US7] Escenario 4: cierre del viaje y vuelta a `DISPONIBLE` (depende de #166).
- [x] T945 [US7] Escenario 5: calificación del cliente a M3 con los ids que devuelve M6.
- [x] T946 [US7] Escenario 6: caídas de cada módulo: timeouts, `429` con `Retry-After` y recuperación sin duplicar efectos.
- [x] T947 [US7] Documento `docs/integraciones/verificacion-conjunta.md`: fecha, entorno, versión de cada módulo, resultados de los seis escenarios y supuestos confirmados o corregidos.

**Criterio independiente**: una corrida documentada de los seis escenarios, con los supuestos de #168 confirmados o corregidos.

**Corrida**: 2026-12-03, entorno conjunto. Evidencia en
[`docs/integraciones/verificacion-conjunta.md`](../../docs/integraciones/verificacion-conjunta.md#pr-9--e2e-escenarios-4-a-6-y-cierre).

---

## Fuera de esta suite

- **Identidad y seguridad**: los puntos de #163 y la coordinación con M1 quedan en sus issues.
- **Defectos de Frontend, Backend, M4, M5 o M6**: Testing los reporta con su test Red en el grupo que corresponda; no los corrige acá.
- **Nuevos jobs de CI**: no se agregan a `.github/workflows/ci.yml`. La verificación conjunta es manual porque el entorno con M4, M5 y M6 no está en CI.

---

## Orden de ejecución

1. PR 1 a 4 (frontend) — no requieren red ni servicios; desbloquean la confianza en los clientes.
2. PR 5 (M5) — define los códigos reales que el frontend clasifica.
3. PR 6 (M6) — depende de la correlación oferta → viaje.
4. PR 7 (M4) — depende del estado que produce M3.
5. PR 8 y 9 (E2E) — requieren los supuestos anteriores confirmados.

## Definición de terminado

- Las 33 tareas están marcadas o justificadas como no aplicables.
- `npm test`, `npx tsc --noEmit`, `npm run lint` y `npm run build` en verde desde `frontend/`.
- `docs/integraciones/verificacion-conjunta.md` tiene una corrida fechada de los seis escenarios.
- Los supuestos de #168 quedaron confirmados o corregidos, con evidencia.
- No se modificaron reglas de negocio, esquemas ni migraciones.
- No se agregaron jobs nuevos a `.github/workflows/ci.yml`.
