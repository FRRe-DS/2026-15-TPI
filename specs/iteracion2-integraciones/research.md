# Investigación (Fase 0): Integraciones de M3 con M4, M5 y M6

Decisiones de diseño con su razón y las alternativas descartadas. No quedan `NEEDS CLARIFICATION`: lo que depende de M5 y M6 se resuelve con puertos y supuestos explícitos.

## 1. Cliente HTTP: `httpx2`, síncrono

- **Decisión**: los adaptadores de M5 y M6 usan `httpx2` con cliente síncrono, `timeout` de 2 s (conexión y lectura) y sin reintentos.
- **Razón**: ya está declarado en el grupo `api` de `backend/pyproject.toml`, así que no suma dependencias. Los endpoints de FastAPI del proyecto son síncronos (corren en el pool de hilos), igual que el acceso a la base.
- **Alternativas**: `requests` (dependencia nueva); `httpx` (solo está en el grupo `test`); cliente asíncrono (obligaría a cambiar casos de uso y unidad de trabajo, que son síncronos).

## 2. Puerto `ClienteM6`; M5 queda pendiente

- **Decisión**: un puerto `ClienteM6` en `aplicacion/puertos/` con una operación por acción del viaje. Resultado y errores de dominio, sin tipos HTTP: devuelve normalmente con el `200` de M6 y lanza `M6NoDisponible` en cualquier falla. Para M5 no se define puerto todavía.
- **Razón**: los contratos de M6 (y de M5) no existen. Con un puerto, el dominio y los casos de uso quedan estables y solo cambia el adaptador cuando M6 publique ruta y cuerpo. Se prueba con simulados.
- **Orden**: los endpoints de M3 se cierran primero contra el simulado (por defecto responde «no disponible»); el adaptador HTTP va en las últimas PRs.
- **Alternativas**: llamar a `httpx2` desde el caso de uso (ata la lógica al transporte y no se prueba sin red).

## 3. Aceptar o rechazar se retira de M3

- **Decisión**: se elimina `POST /solicitudes/{id_solicitud}` (`responderSolicitud`) del contrato (2.1.0) y del código: caso de uso `ResponderSolicitud`, router, esquemas de respuesta y pruebas. El método `Solicitud.responder` y las reglas de vencimiento quedan solo si algo los sigue usando; si no, se eliminan.
- **Razón**: el conductor acepta o rechaza en M5, que expone esa operación. M3 no la ofrece.
- **Consecuencia**: ninguna pieza de M3 pasa hoy una oferta a `ACEPTADO` ni al conductor a `OCUPADO`. La calificación (FR-018) sigue exigiendo una oferta `ACEPTADO`, así que depende de lo que se acuerde con M5 (PR 6).
- **Opciones a acordar con M5** (no se decide acá): que M5 avise a M3 con un endpoint nuevo; que M3 consulte a M5; o que M3 no lleve ese estado y la calificación se valide de otra forma.
- **Impacto**: `frontend/` responde ofertas contra esta ruta (`responderSolicitud` en `frontend/src/lib/api.ts` y la pantalla de solicitudes). Se avisa en la PR 1 y se coordina con Frontend.

## 4. Llamada a M6 dentro de la transacción

- **Decisión**: la acción del viaje bloquea al conductor, valida el viaje aceptado, llama a M6 y, con el `200`, guarda el cambio (`DISPONIBLE` en finalización y cancelación) y confirma. Ante un error no escribe nada.
- **Razón**: una sola llamada por acción y un solo estado final, sin protocolo de compensación. Costo: retener la fila del conductor hasta 2 s.
- **Riesgo**: si M6 responde `200` y M3 no puede guardar, M6 ya registró la acción; se acuerda con M6 cómo reintentar sin duplicar.

## 5. Idempotencia de la oferta y de la calificación

- **Decisión**: un reenvío idéntico devuelve `201` con el registro existente; con datos distintos, `409`. La detección es por unicidad en la base (`id_solicitud_m5`, y par conductor-`id_viaje`; `id_viaje` en calificación) más una lectura previa. Si dos pedidos iguales chocan, el que pierde la carrera relee el ganador y compara.
- **Razón**: M5 y M6 pueden reenviar ante un timeout. Se reutiliza el patrón del proyecto: `flush_aislado` (SAVEPOINT) y `nombre_de_restriccion` para traducir `IntegrityError`, como en DNI y patente.
- **Alternativas**: lectura previa sin restricción única (no es seguro con concurrencia); `INSERT ... ON CONFLICT DO NOTHING` (esconde si los datos coinciden).

## 6. Calificación: totales dentro de la misma transacción

- **Decisión**: el caso de uso bloquea al conductor (`bloquear_conductor`), verifica la oferta `ACEPTADO` del par conductor-`id_viaje`, inserta la calificación y llama a `conductor.registrar_calificacion(puntaje)` (suma y cantidad). Todo en una transacción.
- **Razón**: 20 calificaciones simultáneas deben sumar 20 (SC-004); el bloqueo de la fila del conductor las serializa, como ya pasa con el estado. El promedio se sigue calculando en el dominio.
- **Alternativas**: `UPDATE ... SET suma = suma + :p` sin bloqueo (más corto, pero el dominio dejaría de validar el rango y la invariante de los totales).

## 7. Qué es un «viaje aceptado» para las acciones de M6

- **Decisión**: el viaje en curso del conductor es su oferta `ACEPTADO` más reciente mientras el conductor esté `OCUPADO`. Las acciones del viaje se rechazan sin llamar a M6 si no existe.
- **Razón**: M3 no guarda el viaje como entidad; solo conoce la oferta. Evita pedir un `id_viaje` al cliente que la app ya no tiene que recordar.
- **Alternativa**: que la app mande el `id_viaje` en cada acción y M3 lo valide contra la oferta. Se adopta si M6 lo exige o si hace falta soportar más de un viaje por conductor.
- **Orden de las ofertas aceptadas**: se necesita un criterio de «más reciente»; los ids son UUID sin orden. Se usa `hora_rta` de la oferta (ver [data-model.md](./data-model.md)).

## 8. Liberar al conductor con el `200` de M6

- **Decisión**: con el `200` a finalización o cancelación, `disponibilidad.liberar_conductor(...)` pasa `OCUPADO` a `DISPONIBLE`, en una transacción con el conductor bloqueado. M6 se llama primero; si M3 no puede guardar después, el conductor queda `OCUPADO` y M3 responde error (caso borde del spec).
- **Razón**: el spec pide que la respuesta de M6 gobierne el estado. Reutiliza las reglas de `disponibilidad.py` (un solo lugar decide los cambios de estado).
- **Pendiente**: si M6 debe poder reintentar sin duplicar (idempotencia de finalización). Se acuerda con M6.

## 9. Configuración de M5 y M6

- **Decisión**: `Settings` suma `M6_URL` y `M6_TOKEN` (`SecretStr`), ambos opcionales, más `M6_TIMEOUT_SEGUNDOS` con default 2 (las de M5 se suman cuando se acuerde con ese grupo). Sin URL configurada, el adaptador responde `M6NoDisponible` («no configurado»), así que la API arranca igual. Todo en `.env.example`, sin valores reales.
- **Razón**: no se sabe cómo autentica M5 ni M6; un token fijo por variable es lo más chico que sirve de punto de partida y se cambia al conocer el contrato.
- **Alternativa**: *client credentials* contra el Keycloak del módulo vecino: depende del grupo de seguridad y de lo que acuerde cada módulo. Se evalúa con el issue [#123](https://github.com/FRRe-DS/2026-15-TPI/issues/123).

## 10. Rol `servicio`: una sola cuenta, dos escrituras

- **Decisión**: dependencia nueva `requerir_servicio` en `seguridad.py` (solo `servicio`), usada en `POST .../solicitudes` y `POST .../calificaciones`. No se toca la matriz del resto, donde `servicio` sigue sin escribir.
- **Razón**: el contrato 2.0.0 define una cuenta compartida por M4, M5 y M6. Los tests de la matriz de roles agregan estas dos filas y verifican `403` para `conductor` y `operador`.

## 11. Contrato 2.1.0 es la primera PR

- **Decisión**: la PR 1 sube el contrato a 2.1.0: retira `responderSolicitud` y sus respuestas, suma las 4 acciones del viaje y el error `M6_NO_DISPONIBLE`, actualiza `info.version`, la versión de la app y las pruebas de paridad de rutas. Retira también el código que quedaría sin ruta.
- **Razón**: API-first. El contrato se acuerda antes de implementar y evita que Frontend y otros módulos se integren con una ruta que se va.
- **Nota de versión**: retirar una operación es un cambio incompatible; se mantiene 2.1.0 como se pidió y la descripción de la PR lo advierte.
- **Rutas**: las de las acciones del viaje están en [contracts/operaciones.md](./contracts/operaciones.md) y se confirman con Frontend y M6 antes de mergear.
