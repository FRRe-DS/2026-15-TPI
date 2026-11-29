# Matriz de contratos bilaterales M3

## Regla de aceptación

Cada doble debe construirse a partir del contrato OpenAPI/JWT/evento aprobado por el módulo propietario y validarlo automáticamente. Un OpenAPI que solo incluya `info` y `version` no constituye contrato verificable. Los cambios incompatibles deben hacer fallar el job de CI; no se arregla un test relajando el esquema.

## Contrato vigente de M3

El contrato de M3 tiene **19 operaciones** (3.0.0). Se retiraron `PATCH /integraciones/m4/.../disponibilidad` y `POST /integraciones/m6/.../finalizacion`: M3 ya no expone escrituras para M4 ni M6.

- `Conductor.estado` reemplaza a `conectado` y `disponible`, con los valores `DESCONECTADO`, `CONECTADO`, `DISPONIBLE` y `OCUPADO`.
- `GET /conductores` filtra por `estado`; el filtro `disponible` ya no existe.
- `OCUPADO` se pide con `PATCH /conductores/{id}/estado` solo desde `DISPONIBLE`; desde otro estado responde `422 CONDUCTOR_NO_HABILITADO`.
- El rol `servicio` lee, envía ofertas de M5 y registra calificaciones de M2.

### Catálogo de errores ampliado

Para la Iteración 2, `CODIGOS_POR_ESTADO` de `backend/tests/contrato/test_openapi_ejemplos.py` debe incluir:

| HTTP | Código | Cuándo ocurre |
|---|---|---|
| 403 | `ACCESO_PROHIBIDO` | Un conductor opera sobre otro conductor o su token no trae un `id_conductor` con formato UUID |
| 409 | `SOLICITUD_DUPLICADA` | Ya existe una oferta con el mismo `oferta_id` y datos distintos |
| 409 | `CALIFICACION_DUPLICADA` | El viaje ya fue calificado con otro puntaje o comentario |
| 422 | `CONDUCTOR_NO_HABILITADO` | No puede quedar `DISPONIBLE` (sin aprobación o sin vehículo activo aprobado) ni pedir `OCUPADO` desde otro estado |

Se reutilizan `SOLICITUD_INVALIDA` (400), `NO_AUTENTICADO` (401), `SIN_PERMISOS` (403), `NO_ENCONTRADO` (404), `DATOS_INVALIDOS` (422), `LIMITE_DE_SOLICITUDES` (429), `SERVICIO_TEMPORALMENTE_NO_DISPONIBLE` (503) y `ERROR_INTERNO` (500). El contrato local debe reflejar estos códigos en sus ejemplos; si no coincide, se corrige el ejemplo en una PR de contrato.

### Operaciones de la Iteración 2 y roles

| Operación | operador | conductor | servicio |
|---|---|---|---|
| `GET .../vehiculos/{id}/tipos-servicio` | sí | propio | sí |
| `POST .../vehiculos/{id}/documentacion` | sí | propio | no (`403`) |
| `GET /conductores/{id}/estado` | sí | propio | sí |
| `PATCH /conductores/{id}/estado` | sí | propio | no (`403`) |
| `GET /conductores/{id}/ubicacion` | sí | propio | sí |
| `GET /conductores/{id}/solicitudes` | sí | propio | no (`403`) |
| `POST /solicitudes/ofertas/lotes` | no (`403`) | no (`403`) | sí (M5) |
| `POST /conductores/{id}/calificaciones` | no (`403`) | no (`403`) | sí (M2) |
| `POST /conductores/{id}/calificaciones-cliente` | sí | propio | no (`403`) |

**Reglas de rol**: `servicio` recibe `403` en cualquier escritura fuera de ofertas y calificaciones de conductor, en `PATCH /estado` y en calificaciones de cliente. Un conductor recibe `403` al consultar o modificar datos de otro conductor y en `GET /conductores`. Se requiere un helper de token `servicio` equivalente a los de conductor y operador; la cuenta técnica la define Datos y seguridad.

## Matriz

| Módulo | Rol de M3 / operaciones a verificar | Documento actual comprobado | Requisito para cerrar la frontera |
|---|---|---|---|
| M1 Identidad | Validación de JWT/JWKS y roles; usar token real Keycloak del Compose para E2E. Los claims `id_operador` e `id_conductor` son UUID. | [`specs/iteracion1/contracts/token-jwt.md`](../../iteracion1/contracts/token-jwt.md) describe `realm_access.roles` e `id_operador`; ahora incluye `operador`, `conductor` y `servicio`. No se encontró OpenAPI de M1 en el repo común. | M1 debe publicar el contrato canónico de emisor, claims UUID, JWKS, roles de servicio/usuario y errores. El rol `servicio` solo escribe ofertas y calificaciones de conductor; cualquier otra escritura responde `403`. Acordar mapeo compatible con los tokens del realm de prueba; no aceptar claims alternativos sin acuerdo. |
| M4 Ubicación | M4 consulta M3 en solo lectura: `GET /conductores`, `GET /conductores/{id_conductor}`, `GET /conductores/{id_conductor}/estado` y `GET /conductores/{id_conductor}/ubicacion`. M4 no escribe en M3. El acceso se hace con token `servicio` (solo lectura). | El README local documenta las lecturas y un mapeo preliminar; `contratos/m4_ubicacion/openapi.yml` común solo contiene metadata. | Acordar nombres y tipos (en particular `estado` con sus cuatro valores, ID UUID, coordenadas nulas —nunca `0,0`— y tipo de vehículo), seguridad y respuestas/errores; completar OpenAPI antes del doble. |
| M5 Solicitud | M5 consume M3: `GET /conductores/{id_conductor}/solicitudes` y `POST /solicitudes/ofertas/lotes`. M5 gestiona la aceptación o el rechazo fuera de M3. | `docs/contract/openapi.yaml` 3.0.0 incluye `LoteOfertas`, `ResultadoLoteOfertas` y `Solicitud`; `contratos/m5_solicitud/openapi.yml` común solo contiene metadata. | Acordar modelo, estados (`PENDIENTE`/`VENCIDA`), `oferta_id`, `vence_en`, códigos HTTP (`409 SOLICITUD_DUPLICADA`, `422 DATOS_INVALIDOS`, `404`) y token de servicio; completar el contrato propietario antes del doble. |
| M2 Calificaciones | M2 consume M3: `POST /conductores/{id_conductor}/calificaciones`. La app del conductor usa `POST /conductores/{id_conductor}/calificaciones-cliente`. | `docs/contract/openapi.yaml` 3.0.0 incluye `CalificacionConductorRequest`, `CalificacionConductor`, `CalificacionClienteRequest` y `CalificacionCliente`. | Acordar idempotencia por `id_viaje`, rango de puntaje 1 a 5, longitud del comentario y `409 CALIFICACION_DUPLICADA`; completar el contrato propietario antes del doble. |

**M6 no forma parte de las fronteras de esta iteración.** Sus operaciones se retiraron del contrato de M3, M3 no implementa clientes HTTP salientes y M6 tampoco escribe en M3.

## Tipos de pruebas

- **M1**: doble de JWKS/emisor que firma JWT conforme al contrato aprobado para pruebas de integración contractual; E2E aparte obtiene tokens del Keycloak real de Compose.
- **M2/M4/M5**: validar el contrato consumidor de M3 (campos HTTP que M3 expone). M4 es de solo lectura; M5 envía ofertas con `POST /solicitudes/ofertas/lotes` y M2 registra calificaciones con `POST /conductores/{id}/calificaciones`, ambos con rol `servicio`. En esta iteración M3 no implementa clientes HTTP salientes ni endpoints de escritura para M4/M6. Para las lecturas con rol `servicio`, el doble es un **token firmado con ese rol**, no un endpoint HTTP simulado. No acceder a DBs de los módulos.
- **Mensajes**: RabbitMQ real con una cola exclusiva temporal; validar envelope y payload contra [`eventos-m3.md`](./eventos-m3.md) cuando esté aprobado. **Bloqueado**: no se implementa ni se prueba mientras FR-007/FR-013 siga sin decisión.

Hasta completar los artefactos faltantes, una prueba de esquema local puede cubrir OpenAPI M3 propio pero no se reporta como prueba de integración contractual del módulo vecino.

## Decisiones de planificación

- **Eventos**: el contrato 3.0.0 no define eventos y el backend de la Iteración 2 no los incluye. FR-013 prohíbe introducir funcionalidades de negocio nuevas. La Historia 3/FR-007–FR-009 y la PR 3 quedan bloqueadas hasta que la cátedra decida si M3 publica eventos (spec propio de Backend) o si se retiran.
- **PR 4**: se limita a lo que M3 expone: lecturas de M4 (`GET /conductores`, detalle, `/estado`, `/ubicacion`) y solicitudes de M5. No prueba clientes salientes ni escrituras de M4/M6.
- **Orden**: PR 1 y PR 2 usan endpoints existentes y pueden avanzar sin esperar. La migración `0002` reemplaza `conectado`/`disponible` por `estado`; la `0003` pasa los IDs a UUID y reemplaza ofertas y calificaciones. Los tests que usan columnas anteriores se ajustan al recibirlas. Las pruebas de los 9 endpoints dependen de ambas migraciones y del backend, y van después.
- **Cobertura/CI**: el umbral vigente es `65 %`; se propone `70 %` para la Iteración 2. Las pruebas nuevas de contrato e integración deben ejecutarse en el jobs existentes de `ci.yml` (`contrato`, `test` y `entorno`).
