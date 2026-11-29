# Tareas: Integraciones de M3 con M2, M4, M5 y M6 (backend)

**Entrada**: Documentos de diseño en `specs/iteracion2-integraciones/`
**Requisitos previos**: [plan.md](./plan.md), [spec.md](./spec.md), [research.md](./research.md), [data-model.md](./data-model.md), [contracts/operaciones.md](./contracts/operaciones.md), [quickstart.md](./quickstart.md)

**Alcance**: llevar el código al contrato 3.0.1 (PR #126). M3 solo recibe: no hay clientes hacia otros módulos. Las tareas de base de datos (migración, ORM, seed) son de Datos y seguridad ([#125](https://github.com/FRRe-DS/2026-15-TPI/issues/125)): acá solo figuran las de **repositorio SQL**, que dependen de esa migración.

**Pruebas**: obligatorias (constitución, principio I). Cada implementación va precedida por su test que falla primero (Red → Green → Refactor). Los tests no se modifican para hacerlos pasar. Antes de commitear: `uv run --group dev ruff check .` y `ruff format`.

**Numeración**: T801 en adelante.

**Estado (2026-11-29)**: el backend ya implementa el contrato 3.0.1. La PR 1 entró como #129; las PRs 2 a 4 las cubrió la #128 de Datos y seguridad (ofertas en lote, calificaciones y migración) con los arreglos de revisión, y la ruta del lote pasó a `POST /solicitudes/ofertas/lotes` con la #132. Las tareas se marcaron contra el código de `dev`: las que se resolvieron de otra forma lo indican, y quedan **5 pendientes** (T825, T827, T831, T839 y T850): el `xfail` de campos pendientes del contrato, pruebas contra PostgreSQL del lote atómico y de reenvíos y calificaciones simultáneas, y decidir sobre `registrar_calificacion`.

## Formato: `- [ ] ID [P] [Historia] Descripción con ruta`

- **[P]**: se puede hacer en paralelo con la tarea anterior (archivos distintos, sin depender de tareas incompletas).
- **[US1]…[US6]**: historias de [spec.md](./spec.md): US1 lote de ofertas, US2 listado, US3 `OCUPADO` y retiro de `responderSolicitud`, US4 calificación del conductor, US5 calificación del cliente, US6 `servicio` de solo lectura para M4.
- Rutas relativas a la raíz del repo; los tests nuevos van en `backend/tests/`.

## PRs (todas contra `dev`)

Una responsabilidad por PR y hasta unas 1500 líneas con tests. Sin `Co-authored-by`.

| PR | Rama | Tareas | Historias | Depende de | Líneas (est.) |
|---|---|---|---|---|---|
| 1 | `feat/alinear-contrato-3-0-0` | T801–T811 | US3 | PR #126 mergeada | 600 |
| 2 | `feat/m3-ofertas-lote` | T812–T829 | US1, US2, US6 | PR 1; migración para T827–T829 | 1400 |
| 3 | `feat/m3-calificacion-conductor` | T830–T841 | US4, US6 | migración para T839–T841 | 900 |
| 4 | `feat/m3-calificacion-cliente` | T842–T852 | US5 | migración para T850–T852 | 800 |

```text
#126 ──► PR 1 ──► PR 2
         PR 3 ║ PR 4   (independientes entre sí)
```

- Las PRs avanzan con repositorios en memoria; las tareas SQL van al final de cada PR y esperan la migración. Hasta que esté en `dev`, la descripción avisa la ventana (SQL sin probar contra la base real).
- Las PRs 3 y 4 pueden ir en una sola si el diff lo permite.
- `frontend/` usa la ruta retirada; lo ajusta Frontend (se avisa en la PR 1).

---

## PR 1 — Alinear el código con el contrato: `OCUPADO` y retiro de `responderSolicitud` (US3)

**Meta**: `PATCH` acepta `OCUPADO`; la ruta `POST /solicitudes/{id_solicitud}` deja de existir. **Prueba independiente**: con un conductor `DISPONIBLE`, `PATCH` a `OCUPADO` da `200`; `POST /solicitudes/{id}` da `404`.

- [x] T801 [US3] Test (Red) en `backend/tests/unitarios/dominio/test_disponibilidad.py`: `DISPONIBLE → OCUPADO` cambia el estado; `OCUPADO → OCUPADO` no cambia nada; desde `DESCONECTADO` y `CONECTADO` lanza la transición inválida.
- [x] T802 [US3] Test (Red) en `backend/tests/unitarios/aplicacion/test_actualizar_estado_conductor.py`: el caso de uso acepta `OCUPADO` con esos tres resultados y no toca la ubicación.
- [x] T803 [US3] Test (Red) en `backend/tests/api/test_estado_ubicacion.py`: sacar el `xfail` estricto de `test_actualizar_estado_acepta_ocupado_segun_el_contrato_3_0_0`; reemplazar el test que esperaba `400` para `OCUPADO` por `200` (desde `DISPONIBLE`), `200` sin cambios (ya `OCUPADO`) y `409 TRANSICION_INVALIDA` (desde `CONECTADO` y `DESCONECTADO`); conductor ajeno `403`.
- [x] T804 [US3] Impl (Green) en `backend/app/dominio/disponibilidad.py` y `backend/app/aplicacion/casos_de_uso/actualizar_estado_conductor.py`: soportar `OCUPADO` según la tabla de [contracts/operaciones.md](./contracts/operaciones.md) #5. Cumple T801–T802.
- [x] T805 [US3] Impl (Green) en `backend/app/api/esquemas/` (esquema del `PATCH` de estado) y `backend/app/api/routers/estado.py`: aceptar `OCUPADO` en el cuerpo y mapear la transición inválida a `409 TRANSICION_INVALIDA`. Cumple T803.
- [x] T806 [US3] Test (Red) en `backend/tests/api/test_paridad_rutas.py`: vaciar `RETIRADAS_DEL_CONTRATO` y exigir que el código ya no exponga `responderSolicitud` (la ruta responde `404`).
- [x] T807 [US3] Borrar `backend/tests/unitarios/aplicacion/test_responder_solicitud.py` y los tests de responder de `backend/tests/api/test_solicitudes.py` y `backend/tests/integracion/solicitudes/` (la operación se retira).
- [x] T808 [US3] Impl (Green): borrar `backend/app/aplicacion/casos_de_uso/responder_solicitud.py`, su router y proveedor en `backend/app/api/dependencias.py` (`obtener_caso_responder_solicitud`), los esquemas de respuesta en `backend/app/api/esquemas/solicitud.py` y la referencia en `backend/app/api/seguridad.py` (comentario de roles). Cumple T806.
- [x] T809 [US3] Impl (Refactor): quitar de `backend/app/dominio/errores.py` los errores que solo usaba responder (`SolicitudVencida`, `SolicitudYaRespondida`) y su mapeo en `backend/app/api/errores.py`; dejar `Solicitud.responder` y `RESPUESTAS_VALIDAS` en `backend/app/dominio/solicitud.py` para borrarlos en la PR 2. Confirmar con `grep` que nada más los usa.
- [x] T810 [US3] Quitar de `backend/tests/api/test_paridad_rutas.py` la constante `RETIRADAS_DEL_CONTRATO` y su uso, y de `backend/tests/api/test_estado_ubicacion.py` el `xfail` ya pasado.

  Nota T809: se retiraron solo los mapeos de API; `SolicitudVencida` y `SolicitudYaRespondida` siguen en el dominio porque `Solicitud.responder` (legacy) los lanza hasta que la PR 2 rehaga las ofertas.
- [x] T811 [US3] `docs(specs)`: marcar T801–T810 y verificar `ruff`, `pytest tests/unitarios tests/api` y la paridad de rutas.

**Checkpoint PR 1**: el código coincide con el contrato en `OCUPADO` y en el retiro de la ruta.

---

## PR 2 — Ofertas de M5 en lote (US1, US2, US6)

**Meta**: `POST /solicitudes/ofertas/lotes` guarda el lote de forma atómica e idempotente; el listado devuelve `Solicitud`. **Prueba independiente**: con token `servicio`, enviar un lote de dos conductores y listar las ofertas de cada uno.

### Dominio y casos de uso (con repositorios en memoria)

- [x] T812 [US1] Test (Red) en `backend/tests/unitarios/dominio/test_solicitud.py`: la oferta nueva (`oferta_id`, `solicitud_id`, `id_conductor`, `tipo_vehiculo` `AUTO` o `MOTO`, latitud −90..90, longitud −180..180, `vence_en`) con `estado` `PENDIENTE`; rangos y tipo inválidos lanzan `DatosInvalidos`; `estado_efectivo(ahora)` devuelve `VENCIDA` si `ahora > vence_en`; `mismos_datos(otra)` compara todos los campos menos el id propio. Quitar los tests de `responder`. (Hecha distinto: las validaciones de rango y tipo viven en el caso de uso `RecibirOfertas` (probadas en `test_recibir_ofertas.py`), no en `Solicitud`; `test_solicitud.py` cubre `estado_efectivo` y `mismos_datos`.)
- [x] T813 [US1] Impl (Green) en `backend/app/dominio/solicitud.py`: reemplazar la entidad por la oferta de [data-model.md](./data-model.md) (sin `id_viaje`, `respuesta` ni `hora_rta`), con `crear(...)`, `estado_efectivo` y `mismos_datos`; eliminar `responder` y `RESPUESTAS_VALIDAS`. Cumple T812. (Hecha distinto: la entidad no tiene fábrica `crear(...)`; `Solicitud.responder` ya no existe.)
- [x] T814 [P] [US1] Test (Red) en `backend/tests/unitarios/aplicacion/test_recibir_ofertas.py` (fakes): lote válido guarda una oferta por conductor y devuelve `ofertas_recibidas` = cantidad del lote; reenvío idéntico no guarda nada aunque `vence_en` haya pasado; lote mixto guarda solo las nuevas; mismo `oferta_id` con otros datos lanza `SolicitudDuplicada` sin guardar nada; conductor inexistente lanza no encontrado sin guardar nada; `oferta_id` o `conductor_id` repetido, más de 50 ofertas y `vence_en` pasado (no reenvío) lanzan `DatosInvalidos`; el conductor no necesita estar `DISPONIBLE` ni habilitado.
- [x] T815 [US1] Impl (Green): `SolicitudDuplicada` en `backend/app/dominio/errores.py`; caso de uso `RecibirOfertas` en `backend/app/aplicacion/casos_de_uso/recibir_ofertas.py`; puerto `RepositorioSolicitudes` en `backend/app/aplicacion/puertos/repositorio_solicitudes.py` con `listar_por_oferta_ids`, `guardar_lote` (atómico) y `listar_por_conductor`, sin `obtener` por id propio; ajustar el fake en `backend/tests/unitarios/fakes/repositorios_en_memoria.py`. Cumple T814. (Hecha distinto: el puerto tiene `guardar` y `obtener` por `oferta_id`, sin `guardar_lote` ni `listar_por_oferta_ids`; la atomicidad del lote la da la transacción de la unidad de trabajo.)
- [x] T816 [P] [US2] Test (Red) en `backend/tests/unitarios/aplicacion/test_listar_solicitudes_conductor.py`: el listado devuelve las ofertas del conductor con `PENDIENTE` o `VENCIDA` calculado y filtra por `estado`.
- [x] T817 [US2] Impl (Green) en `backend/app/aplicacion/casos_de_uso/listar_solicitudes_conductor.py`: adaptar a la oferta nueva. Cumple T816.

### API

- [x] T818 [P] [US1] Test (Red) en `backend/tests/api/test_solicitudes.py`: `POST /api/v1/solicitudes/ofertas/lotes` con token `servicio` da `200` con `{solicitud_id, ofertas_recibidas}`; reenvío `200`; `409 SOLICITUD_DUPLICADA`; `404`; `422 DATOS_INVALIDOS` (duplicados, más de 50, rango, tipo, `vence_en`); `400` cuerpo mal formado; `401` sin token; `403` para `conductor` y `operador`. Quitar los casos de `POST /conductores/{id}/solicitudes` si existen.
- [x] T819 [P] [US2] Test (Red) en `backend/tests/api/test_solicitudes.py`: `GET /conductores/{id}/solicitudes` devuelve `oferta_id`, `solicitud_id`, `id_conductor`, `tipo_vehiculo`, las cuatro coordenadas, `estado` y `vence_en`; filtro `estado=PENDIENTE|VENCIDA`; ajeno `403 ACCESO_PROHIBIDO`; operador permitido.
- [x] T820 [US1] Impl (Green) en `backend/app/api/esquemas/solicitud.py`: `LoteOfertas` (hasta 50 ofertas), `OfertaDelLote`, `ResultadoLoteOfertas` y `Solicitud` con los nombres del contrato.
- [x] T821 [US1] Impl (Green): `requerir_servicio` en `backend/app/api/seguridad.py`; proveedor en `backend/app/api/dependencias.py`; `POST /solicitudes/ofertas/lotes` en `backend/app/api/routers/solicitudes.py`; mapear `SolicitudDuplicada` a `409 SOLICITUD_DUPLICADA` en `backend/app/api/errores.py`. Cumple T818.
- [x] T822 [US2] Impl (Green) en `backend/app/api/routers/solicitudes.py`: el `GET` devuelve el esquema nuevo. Cumple T819.
- [x] T823 [US6] Test (Red) en `backend/tests/api/` (matriz de roles): `servicio` lee listado de conductores, conductor, estado y ubicación; recibe `403` en `PATCH` de estado, habilitación, documentación y alta de vehículo; `conductor` y `operador` reciben `403` en `POST /solicitudes/ofertas/lotes`.
- [x] T824 [US6] Impl (Green): ajustar la matriz en `backend/app/api/seguridad.py` si hace falta para T823.
- [ ] T825 [US1] Contrato: en `backend/tests/contrato/conftest.py` quitar `_CAMPOS_PENDIENTES` y los helpers de xfail (`_errores_de_esquema`, `_solo_faltan_campos_pendientes`, `_pendiente_por_ofertas_m5`); las pruebas de ejemplos y de esquema de las ofertas pasan sin `xfail`. Verificar en el CI. (**Pendiente**: `tests/contrato/conftest.py` sigue con `_CAMPOS_PENDIENTES` y el `xfail` de campos faltantes; hay que sacarlos y confirmar en el CI.)
- [x] T826 [US1] Quitar de `backend/tests/api/test_paridad_rutas.py` cualquier excepción restante de `recibirOfertas`; la paridad exige la ruta.

### Repositorio SQL (depende de la migración de Datos y seguridad)

- [ ] T827 [US1] Test de integración (Red) en `backend/tests/integracion/repositorios/` (solo CI): `guardar_lote` guarda todo o nada; unicidad de `oferta_id`; dos lotes iguales en simultáneo dejan una oferta por `oferta_id` (`backend/tests/integracion/concurrencia/`). (**Pendiente**: faltan las pruebas contra PostgreSQL del lote (todo o nada) y de dos lotes iguales en simultáneo; hoy solo se prueba el `oferta_id` repetido en `test_sql_solicitudes.py`.)
- [x] T828 [US1] Impl (Green) en `backend/app/infraestructura/repositorios/sql_solicitudes.py`: `guardar_lote` con `flush_aislado`; traducir `IntegrityError` con `nombre_de_restriccion` en `_errores_sql.py`; quien pierde la carrera relee al ganador y compara. (Hecha distinto: sin `guardar_lote`; `guardar` traduce la unicidad de `oferta_id` y el caso de uso relee y compara si otro lote igual gana la carrera.)
- [x] T829 [US1] `docs(specs)`: marcar T812–T828, correr la suite y avisar en la descripción la ventana de SQL hasta que la migración esté en `dev`.

**Checkpoint PR 2**: M5 envía un lote y los conductores lo ven; la oferta vieja deja de existir en el código.

---

## PR 3 — Calificación del conductor, enviada por M2 (US4, US6)

**Meta**: `POST /conductores/{id}/calificaciones`. **Prueba independiente**: con token `servicio`, calificar a un conductor y consultar su promedio.

- [x] T830 [P] [US4] Test (Red) en `backend/tests/unitarios/dominio/test_calificacion.py`: la calificación (`id_viaje`, `puntaje` entero 1..5, `fecha`) rechaza puntaje fuera de rango o no entero con `DatosInvalidos`.
- [ ] T831 [P] [US4] Test (Red) en `backend/tests/unitarios/dominio/test_conductor.py`: `registrar_calificacion(puntaje)` suma el puntaje y la cantidad y valida el rango; el promedio se calcula con ellos. (**Pendiente o descartar**: no existe `registrar_calificacion`; los totales se prueban en `test_calificar_conductor.py`. Decidir si se extrae al dominio o se descarta la tarea.)
- [x] T832 [US4] Impl (Green): `backend/app/dominio/calificacion.py`, `registrar_calificacion` en `backend/app/dominio/conductor.py`, `CalificacionDuplicada` en `backend/app/dominio/errores.py`. Cumple T830–T831. (Hecha distinto: no existe `Conductor.registrar_calificacion`; `CalificarConductor` suma `suma_puntajes` y `cantidad_calificaciones` en la misma transacción.)
- [x] T833 [US4] Test (Red) en `backend/tests/unitarios/aplicacion/test_calificar_conductor.py` (fakes): `201` con la calificación y totales sumados; reenvío idéntico devuelve la existente sin sumar; otro puntaje para el mismo `id_viaje` lanza `CalificacionDuplicada`; conductor inexistente lanza no encontrado; no se valida contra ninguna oferta.
- [x] T834 [US4] Impl (Green): puerto `backend/app/aplicacion/puertos/repositorio_calificaciones.py` (`guardar`, `obtener_por_viaje`), caso de uso `backend/app/aplicacion/casos_de_uso/calificar_conductor.py` (bloquea al conductor y suma en la misma transacción), `UnidadDeTrabajo` y fakes en memoria. Cumple T833.
- [x] T835 [US4] Test (Red) en `backend/tests/api/test_calificaciones.py`: `POST` con token `servicio` da `201`; reenvío `201`; `409 CALIFICACION_DUPLICADA`; `404`; `422 DATOS_INVALIDOS` (puntaje, `id_viaje` ausente o no UUID); `400` id del path no UUID; `401`; `403` para `conductor` y `operador`.
- [x] T836 [US4] Impl (Green): esquemas `CalificacionConductorRequest` y `CalificacionConductor` en `backend/app/api/esquemas/calificacion.py`, router `backend/app/api/routers/calificaciones.py` registrado en `backend/app/api/main.py`, proveedor en `backend/app/api/dependencias.py`, mapeo de `CalificacionDuplicada` a `409` en `backend/app/api/errores.py`. Cumple T835.
- [x] T837 [US6] Ajustar la matriz de roles (`backend/tests/api/`): `servicio` solo escribe en `POST /solicitudes/ofertas/lotes` y `POST .../calificaciones`.
- [x] T838 [US4] Quitar de `backend/tests/api/test_paridad_rutas.py` lo pendiente de `calificarConductor`; verificar que las pruebas de contrato de la operación pasan.
- [ ] T839 [US4] Test de integración (Red) en `backend/tests/integracion/repositorios/` y `concurrencia/` (solo CI): unicidad de `id_viaje`; 20 calificaciones simultáneas suman 20 en cantidad y promedio. (**Pendiente**: la unicidad de `id_viaje` está probada (`test_sql_calificaciones.py`), pero faltan las 20 calificaciones simultáneas en `tests/integracion/concurrencia/`.)
- [x] T840 [US4] Impl (Green): `backend/app/infraestructura/repositorios/sql_calificaciones.py`, `UnidadDeTrabajo` SQL en `sql_unidad_de_trabajo.py`, traducción del `IntegrityError` de `id_viaje`.
- [x] T841 [US4] `docs(specs)`: marcar T830–T840 y avisar la ventana de SQL en la descripción.

**Checkpoint PR 3**: M2 puede calificar y el promedio del conductor se actualiza.

---

## PR 4 — Calificación del conductor al cliente (US5)

**Meta**: `POST /conductores/{id}/calificaciones-cliente`. **Prueba independiente**: como conductor, calificar a un cliente y repetir.

- [x] T842 [P] [US5] Test (Red) en `backend/tests/unitarios/dominio/test_calificacion_cliente.py`: `puntaje_cli` entero 1..5; `comentario_cli` opcional de hasta 500 caracteres; fuera de eso, `DatosInvalidos`.
- [x] T843 [US5] Impl (Green) en `backend/app/dominio/calificacion.py`: `CalificacionCliente` con `mismos_datos`. Cumple T842.
- [x] T844 [US5] Test (Red) en `backend/tests/unitarios/aplicacion/test_calificar_cliente.py` (fakes): guarda y devuelve la calificación; reenvío idéntico devuelve la existente; otro puntaje o comentario para el mismo (conductor, `id_viaje`) lanza `CalificacionDuplicada`; conductor inexistente lanza no encontrado; no valida viaje ni cliente.
- [x] T845 [US5] Impl (Green): puerto `backend/app/aplicacion/puertos/repositorio_calificaciones_cliente.py`, caso de uso `backend/app/aplicacion/casos_de_uso/calificar_cliente.py`, `UnidadDeTrabajo` y fakes. Cumple T844. (Hecha distinto: no hay puerto aparte; `repositorio_calificaciones.py` también guarda y busca las calificaciones del cliente.)
- [x] T846 [US5] Test (Red) en `backend/tests/api/test_calificaciones_cliente.py`: `201`; reenvío `201`; `409`; `404`; `422` (puntaje, comentario de más de 500); `400`; `401`; `403` para conductor ajeno y para `servicio`; operador permitido.
- [x] T847 [US5] Impl (Green): esquemas `CalificacionClienteRequest` y `CalificacionCliente`, ruta en `backend/app/api/routers/calificaciones.py`, proveedor en `backend/app/api/dependencias.py`. Cumple T846.
- [x] T848 [US5] Quitar de `backend/tests/api/test_paridad_rutas.py` lo pendiente de `calificarCliente`; ajustar la matriz de roles (`servicio` recibe `403`).
- [x] T849 [US5] Verificar las pruebas de contrato de `calificarCliente`.
- [ ] T850 [US5] Test de integración (Red) en `backend/tests/integracion/repositorios/` (solo CI): unicidad de (`id_conductor`, `id_viaje`) y reenvío concurrente. (**Pendiente**: la unicidad de (`id_conductor`, `id_viaje`) está probada, pero falta el reenvío concurrente contra PostgreSQL.)
- [x] T851 [US5] Impl (Green): `backend/app/infraestructura/repositorios/sql_calificaciones_cliente.py` y `UnidadDeTrabajo` SQL. (Hecha distinto: está en `sql_calificaciones.py`, no en un archivo propio.)
- [x] T852 [US5] `docs(specs)`: marcar T842–T851 y avisar la ventana de SQL.

**Checkpoint PR 4**: el conductor puede guardar la calificación del cliente.

---

## Dependencias y orden

- **PR 1** primero: cierra la deuda de la PR #126 y deja el código sin la oferta con respuesta.
- **PR 2** depende de PR 1 (se elimina `Solicitud.responder`). **PR 3 y PR 4** no dependen de las otras: pueden empezar ya, con fakes.
- Dentro de cada PR: test (Red) → implementación (Green) → API → SQL.
- Paralelas: T814 con T816 y T818 con T819 (archivos distintos); T830 con T831; PR 3 con PR 4.

## Estrategia

- **MVP**: PR 1 y PR 2, que habilitan el flujo principal con M5.
- Entrega incremental: cada PR se mergea sola contra `dev`; `ci` en verde antes de mergear. No se mergea con SQL sin la migración sin avisar la ventana.
- Las pruebas de contrato y de integración corren solo en el CI (no hay Docker local).
