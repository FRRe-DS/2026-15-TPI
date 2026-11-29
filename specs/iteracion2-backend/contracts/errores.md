# Contrato interno: catálogo de errores (ampliación)

Amplía el [catálogo de la Iteración 1](../../iteracion1/contracts/errores.md); sus códigos siguen vigentes. Formato de todos los errores: `{"codigo": "...", "mensaje": "..."}`. El `codigo` es estable y en mayúsculas; el `mensaje` es legible y no expone datos sensibles.

## Códigos nuevos

| HTTP | `codigo` | Error de dominio | Cuándo ocurre |
|---|---|---|---|
| 403 | `ACCESO_PROHIBIDO` | `AccesoProhibido` | Un conductor intenta operar sobre otro conductor o su token no trae un `id_conductor` con formato UUID |
| 409 | `SOLICITUD_DUPLICADA` | `SolicitudDuplicada` | Ya existe una oferta con el mismo `oferta_id` y datos distintos |
| 409 | `CALIFICACION_DUPLICADA` | `CalificacionDuplicada` | El viaje ya fue calificado con otro puntaje o comentario |
| 422 | `CONDUCTOR_NO_HABILITADO` | `ConductorNoHabilitado` | No puede quedar `DISPONIBLE` (no está `APROBADA` o no tiene un vehículo activo `APROBADA`) ni pedir `OCUPADO` desde otro estado |

`SOLICITUD_INVALIDA`, `NO_AUTENTICADO`, `SIN_PERMISOS`, `NO_ENCONTRADO`, `DATOS_INVALIDOS`, `LIMITE_DE_SOLICITUDES`, `SERVICIO_TEMPORALMENTE_NO_DISPONIBLE` y `ERROR_INTERNO` se reutilizan sin cambios.

## Uso de los códigos existentes en endpoints nuevos

| HTTP | `codigo` | Cuándo ocurre en la Iteración 2 |
|---|---|---|
| 400 | `SOLICITUD_INVALIDA` | Cuerpo vacío o mal formado, solo `latitud` o solo `longitud`, valores fuera de rango o `estado` de conductor inválido |
| 401 | `NO_AUTENTICADO` | Sin token o inválido, en cualquier endpoint |
| 403 | `SIN_PERMISOS` | El rol no alcanza (por ejemplo `servicio` en una acción de operador o en el `PATCH` de estado) |
| 404 | `NO_ENCONTRADO` | Conductor o vehículo inexistente; vehículo activo inexistente o de otro conductor |
| 422 | `DATOS_INVALIDOS` | Documento de vehículo con vencimiento anterior a la emisión, lote nuevo vencido, IDs repetidos, más de 50 ofertas o puntaje fuera de 1 a 5 |

## Mapeo desde los errores de dominio

| Error de dominio | HTTP | `codigo` |
|---|---|---|
| `NoEncontrado` | 404 | `NO_ENCONTRADO` |
| `AccesoProhibido` | 403 | `ACCESO_PROHIBIDO` |
| `RolNoAutorizado` | 403 | `SIN_PERMISOS` |
| `SolicitudDuplicada` | 409 | `SOLICITUD_DUPLICADA` |
| `CalificacionDuplicada` | 409 | `CALIFICACION_DUPLICADA` |
| `ConductorNoHabilitado` | 422 | `CONDUCTOR_NO_HABILITADO` |
| `DatosInvalidos` | 422 | `DATOS_INVALIDOS` |

Los errores de la tabla nueva y `RolNoAutorizado` se agregan a `MAPEO_ERRORES_DOMINIO` en `backend/app/api/errores.py`. `RolNoAutorizado` lo lanza la política de acceso cuando el rol no alcanza y mantiene el código `SIN_PERMISOS` de la Iteración 1.

## Qué respuestas documenta el contrato

El contrato OpenAPI ya define `Conflict` (`409`), `UnprocessableEntity` (`422`), `TooManyRequests` (`429`) y `ServiceUnavailable` (`503`) como respuestas, además de las respuestas específicas `SolicitudDuplicada` y `CalificacionDuplicada`. El `422` del `PATCH /conductores/{id}/estado` usa en su ejemplo `CONDUCTOR_NO_HABILITADO`. Los códigos de esta tabla deben coincidir con los ejemplos del YAML; si algún ejemplo usa otro código, se corrige el ejemplo en una PR de contrato, no el catálogo.

## Para Testing

`CODIGOS_POR_ESTADO` de `backend/tests/contrato/test_openapi_ejemplos.py` debe incluir estos códigos nuevos y las 19 operaciones del contrato 3.0.0. Ese archivo es del grupo de Testing.
