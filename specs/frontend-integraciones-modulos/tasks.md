# Tasks: cierre de integraciones del frontend de M3

**Input**: Design documents in `specs/frontend-integraciones-modulos/`

**Prerequisites**: `spec.md`, `plan.md`; `research.md` and `contracts/operaciones.md` provide context.

**Tests**: Required by the project's TDD constitution. Each test task must fail before its implementation task.

**Organization**: Tasks are grouped by user story; real-service implementation is gated on the external decisions in Phase 2.

## Phase 1: Setup

El frontend Next.js, Vitest, ESLint y sus convenciones ya existen. No se requiere inicializar otro proyecto ni agregar dependencias para comenzar.

## Phase 2: Foundational — contract and security gates

**Purpose**: Resolve decisions that block production integrations. Record decisions and owners in `specs/frontend-integraciones-modulos/research.md`; do not infer missing authorization or data.

- [ ] T001 [P] Confirm with M1/M6 the issuer, audience, required claims and server-side source of the M6 `DRIVER` token; record the approved flow in `specs/frontend-integraciones-modulos/research.md`.
- [ ] T002 [P] The conductor is the confirmed actor who responds to an offer. Confirm with M5 the deployed route, driver credential/role or scope, and server-side offer-ownership check; record the approved flow in `specs/frontend-integraciones-modulos/research.md`.
- [ ] T003 [P] Confirm an authorized way to resolve the exact M6 `tripId` for an accepted M5 offer; request a contract change from the owning module if no current path is allowed, and record the outcome in `specs/frontend-integraciones-modulos/research.md`.
- [ ] T004 [P] Ask the M4 team to align its outdated 1.0.0 contract with the confirmed flow in which M4 queries driver state/location from M3; record the updated contract or owning-module issue in `specs/frontend-integraciones-modulos/research.md`.
- [ ] T005 [P] Confirm with M6/product how the web app obtains and submits a real `verificationToken` (QR) and `distanceKm`; document the approved UI/data flow in `specs/frontend-integraciones-modulos/research.md`.

**Checkpoint**: Mock/client tests may proceed independently; real M5/M6/M4 integrations must not bypass unresolved gates.

## Phase 3: User Story 1 — aceptar y rechazar ofertas (Priority: P1, MVP)

**Goal**: Show M3 3.0.1 offers and record a valid response with M5 before updating the driver's M3 state.

**Independent Test**: With M3/M5 stubs, verify pending/expired offers, accept/reject payloads, duplicate submission, M5 errors and that M3 changes to `OCUPADO` only after successful acceptance.

### Tests for User Story 1

- [x] T006 [P] [US1] Add M5 client tests for request URL, payload, authorized headers and 200/400/401/403/404/409/410/429/503 responses in `frontend/src/lib/api.m5.test.ts`.
- [x] T007 [P] [US1] Update offer-list tests for M3 3.0.1 fields, pending/expired states, expiry and disabled actions in `frontend/src/components/ListadoSolicitudes.test.tsx`.
- [x] T008 [P] [US1] Add server-action tests for M5 confirmation, double-submit prevention, status transition ordering, M3 update failure after M5 acceptance and visible recovery in `frontend/src/app/solicitudes/page.test.tsx`.

### Implementation for User Story 1

- [ ] T009 [US1] Implement the server-only M5 response client with validated offer IDs and the authorization from T002 in `frontend/src/lib/api.m5.ts`.
- [x] T010 [US1] Update offer types and M3 request/response mapping to `oferta_id`, `solicitud_id`, `id_conductor`, `PENDIENTE` and `VENCIDA` in `frontend/src/lib/tipos.ts` and `frontend/src/lib/api.ts`.
- [ ] T011 [US1] Connect the offer page/server action to the M5 client and update M3 to `OCUPADO` only after M5 confirms acceptance; preserve the assignment and expose safe recovery if the M3 update fails in `frontend/src/app/solicitudes/page.tsx`.
- [x] T012 [US1] Update the offer UI and fixtures to reject expired/non-pending offers and preserve M5 errors in `frontend/src/components/ListadoSolicitudes.tsx` and `frontend/src/mocks/conductor.mock.ts`.

**Checkpoint**: US1 works independently with deterministic M3/M5 stubs; production response remains blocked until T002 is approved.

## Phase 4: User Story 2 — operar el viaje en M6 (Priority: P1)

**Goal**: Drive the assigned trip through M6 arrival, start, completion or cancellation without confusing unrelated trips.

**Independent Test**: With M6 stubs and a correlated trip ID, verify allowed transitions, required action payloads, idempotency/version headers and that failures do not advance UI or M3 state.

### Tests for User Story 2

- [x] T013 [P] [US2] Add M6 client tests for trip reads, `arrived`, `start`, `complete` and `cancel`, including payloads, `Idempotency-Key`, `ETag`/`If-Match` and problem responses in `frontend/src/lib/api.m6.test.ts`.
- [x] T014 [P] [US2] Add trip-page tests for the M6 state machine, correlated trip selection, required QR token/distance/reason and visible errors in `frontend/src/app/viaje/page.test.tsx`.
- [ ] T015 [US2] Add tests for stable, serializable results across server-action boundaries when M3/M5/M6 return errors, including M3 state-update failure after M6 confirms trip closure, in `frontend/src/app/viaje/page.test.tsx` and `frontend/src/app/solicitudes/page.test.tsx`.
- [x] T016 [P] [US2] Add component tests for arrival, start, complete and cancel controls and their pending/error/complete states in `frontend/src/components/ViajeEnCurso.test.tsx`.

### Implementation for User Story 2

- [ ] T017 [US2] Implement the server-only M6 client using the approved M1 `DRIVER` credential flow from T001, with stable per-action `Idempotency-Key` and supported version headers, in `frontend/src/lib/api.m6.ts`.
- [ ] T018 [US2] Implement the approved offer-to-trip lookup from T003; show an explicit blocking state when no exact authorized correlation exists in `frontend/src/app/viaje/page.tsx`.
- [ ] T019 [US2] Replace demo-only trip transitions with M6 `arrived`, `start`, `complete` and `cancel` server actions using T005's real input flow in `frontend/src/app/viaje/page.tsx`.

  Avance de T018-A: cliente `buscarViajePorSolicitud` con tests unitarios (PR #153). T018-B (pantalla) y T019 se detallan a continuación.

  Avance de T018/T019: búsqueda por oferta aceptada y acciones de llegada, cancelación y finalización cableadas. La finalización exige una posición válida del dispositivo. La liberación tras el cierre requiere una precondición de asignación en M3. El inicio real queda diferido por decisión de alcance y las pruebas con servicios reales siguen pendientes.
- [x] T020 [US2] Update the trip component and mock fixtures to reflect M6 states and required action data without displaying demo values as real in `frontend/src/components/ViajeEnCurso.tsx` and `frontend/src/mocks/conductor.mock.ts`.
- [x] T021 [US2] Normalize expected M3/M5/M6 errors into serializable module/status/code results and retain safe retry details in `frontend/src/lib/api.ts`, `frontend/src/lib/api.m5.ts`, `frontend/src/lib/api.m6.ts` and their server-action callers.

**Checkpoint**: US2 is independently testable against stubs; the real trip flow requires T001, T003 and T005.

T021 quedó implementada localmente. T015 cubre fallos serializables y cierres con disponibilidad pendiente usando mocks. La prueba de un PATCH fallido después del cierre sigue bloqueada por el contrato de M3. La validación contra servicios desplegados sigue pendiente.

## Phase 5: User Story 3 — mantener disponibilidad y ubicación (Priority: P1)

**Goal**: Send state and coordinates to M3 for M4 to query there, and stop location updates when the trip ends.

**Independent Test**: Stub M3 and verify paired coordinates, M3-managed location timestamp, update failures, and simulator start/stop behavior. Verify M4 only through evidence that it queries M3.

### Tests for User Story 3

- [x] T022 [P] [US3] Add M3 contract tests for paired coordinates, state transitions and the 3.0.1 request/response fields in `frontend/src/lib/api.conductor.test.ts`.
- [x] T023 [P] [US3] Test location route authentication, validation, M3 errors and timestamp handling in `frontend/src/app/api/ubicacion/route.test.ts`.
- [x] T024 [P] [US3] Test location simulation start/stop, active-trip lifecycle and surfaced failures in `frontend/src/lib/simuladorUbicacion.test.ts`.

### Implementation for User Story 3

- [x] T025 [US3] Update M3 conductor, state and location types and API parsing to contract 3.0.1 in `frontend/src/lib/tipos.ts` and `frontend/src/lib/api.ts`.
- [x] T026 [US3] Connect the active-trip location simulator to the M3 route, send only fields supported by M3 3.0.1 (M3 records the update timestamp), and surface failed updates in `frontend/src/lib/simuladorUbicacion.ts` and `frontend/src/app/api/ubicacion/route.ts`.
- [x] T027 [US3] Keep state transitions consistent with confirmed M5/M6 outcomes and prevent an early return to `DISPONIBLE` in `frontend/src/app/estado/page.tsx` and `frontend/src/app/viaje/page.tsx`.
- [ ] T028 [US3] Verify in the integration environment that M4 queries M3's state/location GET endpoints and record route/auth evidence or an owning-module issue in `specs/frontend-integraciones-modulos/research.md`; do not add a browser-to-M4 client or infer a M3 push.

**Checkpoint**: The app uses M3 only. The M4→M3 query direction is confirmed; T004 tracks correction of M4's outdated contract, and T028 tracks integration evidence.

## Phase 6: User Story 4 — consultar puntaje y calificar (Priority: P2)

**Goal**: Show the M3 driver rating summary and submit a client rating for the M6-confirmed trip.

**Independent Test**: With M3 stubs, verify zero/null rating display, 1–5 validation, optional comment limits, idempotent retry and 409 conflict.

### Tests for User Story 4

- [x] T029 [US4] Test M3 profile rating fields, client-rating validation, idempotent identical retry and conflicting repeat in `frontend/src/lib/api.conductor.test.ts`.
- [x] T030 [US4] Test rating summary and post-trip rating form states in `frontend/src/components/ControlEstado.test.tsx` and `frontend/src/components/ViajeEnCurso.test.tsx`.

### Implementation for User Story 4

- [x] T031 [US4] Add typed M3 profile lookup and client-rating methods matching contract 3.0.1 in `frontend/src/lib/api.ts` and `frontend/src/lib/tipos.ts`.
- [x] T032 [US4] Show the driver's M3 rating summary in the existing state-control screen without adding a new route in `frontend/src/components/ControlEstado.tsx`.
- [x] T033 [US4] Offer client rating after a confirmed completed trip and submit the M6 trip ID and client ID to M3 in `frontend/src/components/ViajeEnCurso.tsx`.

**Checkpoint**: The app reads and writes ratings only through M3; it does not call M2. T033 is implemented locally with mock tests; end-to-end validation against deployed M3, M5 and M6 is pending.

## Phase 7: User Story 5 — distinguir demo de integración real (Priority: P2)

**Goal**: Keep deterministic mocks for local testing and document which integrations are real and which are blocked.

**Independent Test**: Run the mock journey and failure cases with Vitest; inspect configuration and production build output for server-only secrets.

### Tests for User Story 5

- [x] T034 [P] [US5] Add a mock-flow integration test covering login, availability, offer response, trip actions, location and ratings in `frontend/src/lib/flujoConductor.mock.test.ts`.
- [x] T035 [P] [US5] Test mock modules for independent M3/M5/M6 success and failure outcomes in `frontend/src/mocks/conductor.mock.test.ts`.

### Implementation for User Story 5

- [x] T036 [US5] Extend deterministic fixtures for M3/M5/M6 success and error cases without claiming to test real authorization in `frontend/src/mocks/conductor.mock.ts`.
- [x] T037 [US5] Document server-only M5/M6 configuration, demo-vs-real behavior and unresolved gates in `frontend/.env.example` and `frontend/README.md`.
- [x] T038 [US5] Run `npm test`, `npm run lint` and `npm run build` in `frontend/`; record real-service integration evidence and remaining blockers in `specs/frontend-integraciones-modulos/research.md`.

## Dependencies & Execution Order

### Phase dependencies

- Phase 1 is already satisfied by the existing frontend project and Vitest setup.
- Phase 2 gates do not block isolated mocks/client tests, but block production integration for their respective modules.
- User stories can be worked on in parallel where tasks use different files; integration points must follow the dependencies below.
- Phase 7 final validation follows completion of the intended user stories.

### User story dependencies

- **US1 (P1)**: Mock/UI work can start immediately; the production M5 response depends on T002.
- **US2 (P1)**: Client tests can start immediately; production actions depend on T001, T003 and T005 and on US1 producing the accepted offer.
- **US3 (P1)**: Tests can start immediately; M4 interoperability depends on T004.
- **US4 (P2)**: Profile reading is independent; post-trip rating depends on the M6-confirmed trip ID from US2.
- **US5 (P2)**: Integrated mock validation follows US1–US4; documentation and env review can proceed in parallel.

### Parallel opportunities

- T001–T005 can be coordinated independently with their owning modules.
- US1 tests T006–T008, US2 tests T013–T016, and US3 tests T022–T024 can be developed in parallel; test tasks marked `[P]` use separate files.
- US1 mock/UI work, US3 M3 location tests, and US4 profile summary work can proceed in parallel after the relevant tests are in place.
- Real M6 action implementation must wait for the identity, trip-correlation, and QR/distance decisions.

## Implementation Strategy

### MVP

Deliver US1 offer response with deterministic M3/M5 tests first. Enable production M5 response only after T002 confirms caller identity and offer ownership checks. Do not claim the entire trip flow as production-ready until US2 gates close.

### Incremental delivery

1. Complete US1 with mocks and confirmed M5 authorization.
2. Complete US2 with exact trip correlation and confirmed M6 credentials/input flow.
3. Complete US3 and verify that M4 queries M3 for state and location.
4. Complete US4 profile and client rating.
5. Complete US5 integration evidence, configuration and regression checks.

## Notes

- Every implementation task has a preceding test task; follow `docs/constitucion.md`'s Red → Green → Refactor rule.
- M4 and M2 are not called from the browser.
- Do not mark a real integration complete based only on mock behavior or an unapproved external gate.
- The source contracts for M4/M5/M6 were supplied from Downloads and are summarized in `contracts/operaciones.md`; re-check their latest agreed versions before implementation.
