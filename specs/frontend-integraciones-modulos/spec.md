# Especificación: cierre de integraciones del frontend de M3

**Módulo**: M3 · App del conductor

**Issue de seguimiento**: [#131](https://github.com/FRRe-DS/2026-15-TPI/issues/131)

**Contrato M3**: `docs/contract/openapi.yaml` 3.0.1

**Contratos externos revisados**: M4 1.0.0, M5 1.5.0 y M6 1.0.0; resumen y discrepancias en [operaciones.md](./contracts/operaciones.md).

## Contexto

El frontend ya tiene login, estado, ofertas, viaje, ubicación y mocks. La integración pendiente no es conectar cada pantalla directamente a cada módulo: debe respetar la propiedad y autenticación definidas en los contratos. La app informa estado y ubicación a M3; según el contrato M3 3.0.1, M4 consulta esos datos a M3 mediante GET. La app usa además M3 para perfil y calificación al cliente, M5 para aceptar o rechazar ofertas y M6 para operar viajes. M2 califica al conductor en M3; la app solo lee desde M3 el puntaje resultante.

Esta funcionalidad completa el flujo desde iniciar sesión hasta cerrar un viaje real, conserva el modo demo y valida las dependencias entre módulos. No reemplaza las APIs ni cambia contratos por decisión unilateral del frontend.

## Historias de usuario

### US1 — Ofertas de M5 (P1)

Como conductor quiero ver las ofertas que M5 generó y responder una oferta vigente para que la asignación quede registrada en el módulo dueño del despacho.

**Criterios de aceptación**

1. La lista se carga desde M3 con `oferta_id`, `solicitud_id`, `id_conductor`, coordenadas, `estado` (`PENDIENTE` o `VENCIDA`) y `vence_en`.
2. Solo una oferta `PENDIENTE` y vigente permite aceptar o rechazar.
3. La respuesta se registra en M5 mediante `POST /ofertas/{oferta_id}/responder` y su cuerpo contiene `solicitud_id`, `oferta_id`, `conductor_id` y `respuesta` (`aceptado` o `rechazado`).
4. El conductor solo pasa a `OCUPADO` después de que M5 confirme la aceptación y M3 confirme el cambio de estado.
5. Se conservan errores distinguibles de M5 (`409`, `410`, `401`, `403`, `429`, `503`) y se bloquean dobles envíos.
6. Si M5 confirma la aceptación pero M3 falla al actualizar el estado, la app conserva la asignación y permite recuperarse sin volver a responder la oferta.

### US2 — Ciclo de vida del viaje en M6 (P1)

Como conductor quiero registrar llegada, inicio, finalización o cancelación en M6, con el viaje asociado a la oferta que acepté.

**Criterios de aceptación**

1. El viaje activo se identifica con un mecanismo permitido por los contratos; no se selecciona una asignación arbitraria.
2. Las acciones válidas siguen `PENDING_ARRIVAL → DRIVER_ARRIVED → IN_PROGRESS → COMPLETED`, o `CANCELLED` cuando el estado y motivo lo permiten.
3. Iniciar exige `verificationToken`; completar exige `distanceKm`; cancelar exige un motivo permitido para `DRIVER`.
4. Las acciones envían `Idempotency-Key`; usan `ETag`/`If-Match` cuando hay versión vigente y muestran conflictos, precondiciones y errores de dependencia sin presentarlos como éxitos.
5. M3 vuelve a `DISPONIBLE` únicamente después de que M6 confirme `COMPLETED` o `CANCELLED`. Un fallo parcial deja una acción de reintento/reconciliación clara.

### US3 — Ubicación y disponibilidad interoperables (P1)

Como conductor quiero informar mi disponibilidad y ubicación a M3 para que M4 pueda consultarlas desde el backend de M3, sin exponer credenciales de servicio al navegador.

**Criterios de aceptación**

1. La app informa estados y coordenadas a M3 con el contrato 3.0.1.
2. El frontend informa estado y coordenadas a M3 mediante sus operaciones de conductor; M4 consulta el estado y la última ubicación a M3 mediante GET, con la identidad autorizada por el contrato M3. El navegador no invoca M4 ni recibe credenciales de servicio.
3. Durante el viaje, el frontend informa coordenadas a M3 en el intervalo acordado. M3 registra la fecha de actualización según su contrato; el frontend no inventa ni envía timestamps no admitidos. El envío termina al completar/cancelar o al perder el viaje activo.
4. Los errores al actualizar M3 se muestran y no se presentan como una ubicación sincronizada. La disponibilidad de las consultas de M4 debe verificarse en el entorno de integración.

### US4 — Perfil y calificación al cliente (P2)

Como conductor quiero consultar mi puntaje y calificar al cliente al terminar el viaje.

**Criterios de aceptación**

1. El resumen muestra `puntaje_promedio` y `cantidad_calificaciones` desde M3, incluyendo el caso sin calificaciones.
2. Al finalizar un viaje, la app puede enviar a M3 `id_viaje`, `id_cliente`, `puntaje_cli` (1–5) y un comentario opcional de hasta 500 caracteres.
3. Reintentar una calificación idéntica no duplica el registro; una distinta para el mismo viaje muestra el conflicto 409.
4. No se llama a M2 desde el frontend: M2 es quien registra en M3 las calificaciones del conductor.

### US5 — Recorrido demo y documentación (P2)

Como equipo quiero repetir el flujo en modo demo y distinguirlo de las dependencias reales.

**Criterios de aceptación**

1. `USE_MOCK=true` mantiene el flujo de login y pantallas simuladas, y cubre las acciones y errores nuevos sin credenciales de otros módulos.
2. El README identifica qué está simulado y cuáles son los requisitos para el modo real.
3. Los tests, lint y build de producción pasan; la prueba manual integral registra dependencias disponibles y bloqueos externos.

## Requisitos

- **FR-001**: Toda petición con credenciales o tokens de servicio se ejecuta en servidor; no se exponen secretos al navegador.
- **FR-002**: Los tipos y mapeos siguen los contratos versionados indicados en esta especificación.
- **FR-003**: Los errores de M3, M5 y M6 se normalizan a resultados serializables conservando módulo, status y código.
- **FR-004**: Una aceptación, transición de estado o acción M6 no se considera exitosa hasta recibir confirmación del módulo propietario.
- **FR-005**: Reintentos de acciones mutables usan claves estables de idempotencia cuando el contrato las admite.
- **FR-006**: El modo mock simula los límites de M3/M5/M6; no cambia el comportamiento del modo real ni pretende probar autorización externa.
- **FR-007**: La interfaz informa estado y ubicación a M3 y no realiza llamadas directas a M4. Según M3 3.0.1, M4 consume esos datos consultando M3; no se presupone una publicación/push M3→M4.
- **FR-008**: Si no existe un identificador de viaje correlacionable de forma segura, el flujo se detiene con un estado explícito; nunca se elige “el viaje más reciente” sin validar su relación con la oferta.

## Fuera de alcance

- Cambios de implementación en M3 backend, M4, M5, M6, M1 o M2.
- Cambios unilaterales a sus OpenAPI o a la configuración de identidad.
- GPS real, mapas, lectura de QR con hardware o determinación automática de distancia recorrida.
- Operaciones de reserva, despacho, creación de solicitudes de clientes o pantallas administrativas nuevas.

## Dependencias que bloquean la integración real

1. **Token M6**: M6 exige JWT emitido por M1 y rol `DRIVER`; confirmar que el login actual de M3 puede producir un token aceptado o acordar el intercambio seguro.
2. **Respuesta en M5**: el conductor es quien responde a la oferta. El contrato revisado describe M3 autenticado y el repo de M5 evidencia diferencias de ruta/autorización; confirmar con M5 cómo se autentica esa acción del conductor y cómo se valida la pertenencia a la oferta.
3. **Correlación del viaje**: M5 responde `{repetida}` al responder; su lectura de solicitud permite `viaje_id` a cliente/operador/servicio y M6 resume viajes sin `requestId`. Confirmar un camino autorizado para recuperar el `tripId` exacto.
4. **M4**: el contrato M4 1.0.0 está desactualizado respecto del flujo confirmado por el equipo: M4 consulta estado y ubicación desde M3; M3 3.0.1 refleja ese sentido mediante GET de M4 a M3. No implementar un push desde M3 ni desde el navegador.
5. **Datos para M6**: confirmar cómo la interfaz obtiene `verificationToken` y `distanceKm` en la app web. No inventar códigos ni presentar valores de demo como datos reales.

## Criterios de éxito

- **SC-001**: el conductor puede recorrer login → disponible → oferta → aceptación → llegada → inicio → completar/cancelar con respuestas confirmadas por M3, M5 y M6.
- **SC-002**: no hay llamada de navegador a M4 ni token de servicio en bundles o respuestas al cliente.
- **SC-003**: un error o timeout en cada frontera conserva su status/código, no produce una transición visual de éxito y permite una recuperación segura.
- **SC-004**: modo demo y modo real están diferenciados en README y en configuración.
- **SC-005**: `npm test`, `npm run lint` y `npm run build` pasan; la prueba integral real solo se marca completa cuando todos los servicios y decisiones bloqueantes están disponibles.
