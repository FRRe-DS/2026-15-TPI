# Plan: cierre de integraciones del frontend de M3

**Spec**: [spec.md](./spec.md)

**Tareas**: [tasks.md](./tasks.md)

**Contratos**: [operaciones.md](./contracts/operaciones.md)

## Enfoque

Completar el flujo con el BFF que ya ofrece Next.js: Server Components/Actions y route handlers locales. El navegador conserva la sesión httpOnly del conductor; nunca recibe tokens de M5/M6 ni una credencial de servicio. Los adaptadores convierten cada módulo a resultados serializables `{ok, status, codigo, mensaje, data}` para que las pantallas no dependan de errores no serializables entre Server Actions.

## Topología de llamadas

```text
Navegador
  └─ Next.js BFF (sesión del conductor, validación de pertenencia)
       ├─ M3: perfil, estado, solicitudes, ubicación, calificación al cliente
       ├─ M5: respuesta de oferta (con identidad autorizada acordada)
       └─ M6: consulta y ciclo de vida del viaje (JWT M1 rol DRIVER)

M4 ── GET de estado/ubicación, identidad autorizada ──> M3 backend
M2 backend ── identidad de servicio autorizada ──> M3 (calificación del conductor)
```

M4 y M2 no son clientes directos del frontend. La pantalla informa estado y ubicación a M3; M4 consulta esos datos desde el backend/base de datos de M3. El OpenAPI M4 1.0.0 está desactualizado al describir escrituras desde M3; no implementar un push.

## Secuencia de implementación

1. Cerrar gates de identidad, permisos de M5, correlación oferta-viaje, consulta M4→M3 y datos para M6.
2. Agregar pruebas primero y adaptadores server-only para M5 y M6; normalizar errores y reintentos.
3. Cambiar solicitudes para mostrar el modelo 3.0.1 de M3 y aceptar/rechazar en M5. Solo tras confirmación, marcar `OCUPADO` en M3.
4. Correlacionar la asignación con el viaje exacto y conectar los pasos permitidos por M6 (llegada, token QR, finalización/distancia y cancelación).
5. Informar `DISPONIBLE` a M3 solo tras confirmación de cierre de M6. Agregar recuperación para fallos parciales y mantener estado coherente.
6. Confirmar que M4 consulta estado/ubicación en M3; agregar perfil/puntaje y calificación del cliente en M3.
7. Validar en mocks y luego contra servicios reales; actualizar README y registrar los bloqueos que no sean propiedad de Frontend.

## Diseño técnico

- Mantener `API_URL` para M3 y agregar URL de servidor solo para módulos llamados por el BFF, con nombres consistentes con `.env.example`; no exponerlos con prefijo `NEXT_PUBLIC_`.
- M3 usa `oferta_id`/`solicitud_id`/`id_conductor` y estados `PENDIENTE`/`VENCIDA`. M5 usa `oferta_id`, `solicitud_id`, `conductor_id` y enum en minúscula.
- M6 actions incluyen `arrived`, `start` (requiere `verificationToken`), `complete` (requiere `distanceKm`) y `cancel` (requiere motivo). Incluir `Idempotency-Key`; propagar `ETag`/`If-Match` si M6 devuelve versión y la acción siguiente tiene ese dato.
- No crear viaje desde la app: `POST /trips` está reservado a `SYSTEM` (M5).
- Configurar stubs deterministas para M3/M5/M6 en los tests; no hacer tests dependientes de servicios compartidos.
- Mantener accesibilidad y estados carga/error/vacío en cada flujo.

## Constitution check

- **TDD**: cada cambio de comportamiento tiene primero un test fallido en Vitest; no se agrega código de producción antes de la prueba.
- **API-first / modularidad**: usar los OpenAPI acordados; no llamar bases de datos ni APIs internas de M2/M4 desde el navegador.
- **Secretos**: guardar credenciales y tokens de servicio en el servidor; no agregar variables `NEXT_PUBLIC_*` para integraciones privadas.
- **Calidad**: preservar Next.js/TypeScript/Vitest existentes y ejecutar tests, ESLint y build. El umbral de cobertura y ruff de la constitución aplican al backend, no se reinterpreta aquí como gate del frontend.

## Gates de arquitectura / seguridad

| Gate | Decisión necesaria | No avanzar con |
|---|---|---|
| Identidad M6 | Emisor, audience/claims y obtención del rol `DRIVER` M1 | Pasar el token del realm M3 por suposición |
| M5 responder | Identidad autorizada y comprobación de que la oferta es del conductor | Confiar en un `conductor_id` arbitrario enviado por el navegador |
| Correlación | Cómo recuperar el `tripId` de la aceptación concreta | Abrir el viaje más reciente sin correlación |
| M4 ubicación/estado | Alinear el contrato M4 desactualizado con el flujo confirmado: M4 consulta a M3 | Implementar push M3→M4 o llamar a M4 desde el cliente |
| Inicio/cierre | Origen de `verificationToken` y `distanceKm` en UI real | Usar valores fijos fuera del mock |

Cada gate se documenta como una tarea de coordinación; el dueño de la decisión es el módulo correspondiente. Si requiere cambio de OpenAPI/backend, abrir la tarea en el repo/issue dueño antes de declarar bloqueada la implementación de frontend.

## Reparto propuesto

PRs chicas en este orden, todas contra `dev` o apiladas sobre su dependencia:

1. **Ofertas M5** (T006–T012), depende de autorización y pertenencia verificadas.
2. **Ciclo M6 y sincronización de estado M3** (T013–T021), depende de identidad, correlación y datos de inicio/cierre.
3. **Ubicación M3–M4** (T022–T028), depende de verificar la consulta de M4 a M3 y alinear los contratos.
4. **Perfil y calificación** (T029–T033), el envío depende del viaje M6 confirmado.
5. **Mocks, documentación y calidad** (T034–T038).

El MVP puede completar primero US1 con dobles deterministas; no declarar integrada la ruta real hasta cerrar T002.

No se declara un stack de PRs hasta que las decisiones estén cerradas y el tamaño real de cada diff se conozca.

## Verificación

- Tests unitarios de clientes HTTP: método, ruta, headers, payload, errores y esquema de respuesta por módulo.
- Tests de componentes: estados, transiciones exitosas, errores y repetición/timeout.
- E2E mock con respuestas simuladas independientes para M3, M5 y M6.
- E2E real solo con identidades y servicios acordados; validar que M4 consulta en M3 el estado y ubicación informados por la app.
- `npm test`, `npm run lint`, `npm run build`.

## Riesgos

- Los contratos M4/M5/M6 en `Downloads` son contratos de otros grupos y no están versionados en este checkout. Las operaciones relevantes quedaron resumidas en `contracts/operaciones.md`; al implementar se debe cotejar contra la copia publicada/actualizada por cada grupo.
- M5 no expone un `tripId` en la respuesta de `responderOferta`; M6 no incluye `requestId` en `TripSummary`. La correlación segura requiere validar un camino de lectura de M5/M6 o pedir una ampliación contractual.
- M3 3.0.1 y la aclaración del equipo establecen que M4 consulta estado/ubicación en M3. El contrato M4 1.0.0 está desactualizado y debe alinearse; no tomar sus PUT como el flujo vigente.
