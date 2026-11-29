# Investigación (Fase 0): Integraciones de M3 con M2, M4, M5 y M6

Decisiones de diseño con su razón y las alternativas descartadas. No quedan `NEEDS CLARIFICATION`: lo que depende de otros módulos está como dependencia explícita en el spec.

## 1. M3 no llama a otros módulos

- **Decisión**: no hay clientes HTTP ni puertos hacia M5, M6 o M2. El conductor responde la oferta en M5 y opera el viaje en M6 desde la app, que después informa el estado con `PATCH /conductores/{id}/estado`.
- **Razón**: lo decidió el equipo (opción C de [#124](https://github.com/FRRe-DS/2026-15-TPI/issues/124)). Evita que M3 dependa de la disponibilidad de otro módulo y no suma dependencias, variables de entorno ni tokens salientes.
- **Costo aceptado**: M3 no verifica que la aceptación o el viaje hayan ocurrido; si la app falla entre M5/M6 y M3, el estado queda desfasado.
- **Alternativas**: A (M3 reenvía a M5 o M6) y B (los módulos avisan a M3 con rol `servicio`); ver #124.

## 2. M4 consulta por `GET`

- **Decisión**: M3 no empuja ubicación ni estado a M4; M4 los consulta con los `GET` que ya existen.
- **Razón**: lo acordó el equipo con M4. No hay trabajo nuevo de backend.

## 3. Retiro de `responderSolicitud`

- **Decisión**: se elimina del código el caso de uso, el router, los esquemas, los errores propios (`SolicitudVencida`, `SolicitudYaRespondida` y los códigos que solo usaba) y las pruebas. `Solicitud.responder` se elimina cuando se rehace la oferta (PR 2).
- **Razón**: aceptar o rechazar es de M5. El contrato ya no la tiene y la paridad de rutas lo exige.
- **Consecuencia**: una oferta nunca pasa a `ACEPTADO` o `RECHAZADO` en M3; el estado guardado es `PENDIENTE` y `VENCIDA` se calcula.
- **Impacto**: `frontend/` usa la ruta (`frontend/src/lib/api.ts`, `frontend/src/app/solicitudes/page.tsx`); lo ajusta Frontend.

## 4. `OCUPADO` por `PATCH`

- **Decisión**: la transición `DISPONIBLE → OCUPADO` se suma a `disponibilidad.py`, donde ya viven las demás; `OCUPADO → OCUPADO` es un no-op con `200`; desde `DESCONECTADO` o `CONECTADO`, `409 TRANSICION_INVALIDA`.
- **Razón**: un solo lugar decide los cambios de estado, y la idempotencia permite que la app reintente.

## 5. Lote de ofertas: atómico e idempotente por `oferta_id`

- **Decisión**: un caso de uso `RecibirOfertas` abre una transacción, valida el lote (duplicados internos, máximo de 50, rangos, `tipo_vehiculo`), verifica que existan todos los conductores, busca las ofertas por `oferta_id` y: si existen idénticas las deja; si existen con otros datos, `409`; las nuevas las inserta. Si falla algo, se revierte todo. La idempotencia se evalúa antes que `vence_en`.
- **Razón**: M5 puede reenviar ante un timeout y exige 200 en un reenvío. La unicidad de `oferta_id` en la base cubre dos lotes simultáneos: quien pierde la carrera relee al ganador y compara.
- **Patrón del proyecto**: `flush_aislado` (SAVEPOINT) y `nombre_de_restriccion` para traducir `IntegrityError`, como en DNI y patente.
- **Alternativas**: `INSERT ... ON CONFLICT DO NOTHING` (esconde si los datos coinciden); una transacción por oferta (no da todo o nada).

## 6. Comparación de «mismos datos»

- **Decisión**: la oferta compara `solicitud_id`, `id_conductor`, `tipo_vehiculo`, las cuatro coordenadas y `vence_en`. Un método `mismos_datos(otra)` del dominio la hace.
- **Razón**: son los campos del lote; el reenvío de M5 es siempre el mismo lote.

## 7. Calificaciones: solo guardar

- **Decisión**: dos casos de uso separados (`CalificarConductor`, `CalificarCliente`) con repositorios propios. M3 no valida el viaje, el cliente ni una oferta. La del conductor bloquea la fila del conductor (`bloquear_conductor`), inserta la calificación y llama a `conductor.registrar_calificacion(puntaje)`; todo en una transacción.
- **Razón**: M3 no conoce el viaje. 20 calificaciones simultáneas deben sumar 20 (SC-003); el bloqueo de fila las serializa, como ya pasa con el estado.
- **Idempotencia**: unicidad por `id_viaje` (conductor) y por (`id_conductor`, `id_viaje`) (cliente); un reenvío idéntico devuelve la existente, otros datos `409`.
- **Alternativas**: `UPDATE ... SET suma = suma + :p` sin bloqueo (el dominio dejaría de validar el rango y los totales).

## 8. Rol `servicio`: una sola cuenta, dos escrituras

- **Decisión**: una dependencia `requerir_servicio` (solo `servicio`) en `POST /solicitudes/ofertas/lotes` y `POST .../calificaciones`. En `calificaciones-cliente` rige el acceso del conductor dueño y el operador. No se toca la matriz del resto.
- **Razón**: el contrato define una cuenta compartida por M4, M5 y M2. La matriz de roles agrega estas filas con `403` para los roles que no corresponden.
- **Riesgo aceptado**: cualquier módulo con ese token puede calificar a cualquier conductor. Separar roles o claims por módulo lo ve Datos y seguridad.

## 9. Token

- **Decisión**: fuera del alcance de Backend. M6 espera un token de M1 con rol `DRIVER`; el nuestro sale del realm `m3` con el claim `id_conductor`. Datos y seguridad lo resuelve o refactoriza.
