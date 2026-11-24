# Tareas: Oferta de viaje y calificación recibida (backend de M3)

**Entrada**: Documentos de diseño en `specs/iteracion2-integraciones/`
**Requisitos previos**: [plan.md](./plan.md), [spec.md](./spec.md), [research.md](./research.md), [data-model.md](./data-model.md), [contracts/](./contracts/), [quickstart.md](./quickstart.md)

**Alcance de esta lista**: solo las dos operaciones de entrada que **seguro** hay que implementar y que ya están en el contrato 2.0.0:

| Operación del contrato 2.0.0 | Quién la llama | Rol | Issue |
|---|---|---|---|
| `POST /conductores/{id_conductor}/solicitudes` (`crearSolicitudConductor`) | M5 | `servicio` | #111 |
| `POST /conductores/{id_conductor}/calificaciones` (`calificarConductor`) | M6 | `servicio` | #113 |

**Quedan fuera hasta que se decida con M5 y M6** ([#124](https://github.com/FRRe-DS/2026-15-TPI/issues/124)): el contrato 2.1.0, el retiro o cambio de `responderSolicitud`, las acciones del viaje, los clientes HTTP de M5 y M6 y cómo M3 se entera de que el conductor aceptó. Cuando se decida, se vuelve a correr `/speckit-tasks` con el spec y el plan actualizados. No se toca el contrato ni `responderSolicitud`.

**Pruebas**: obligatorias (constitución, principio I). Cada tarea de implementación va precedida por su tarea de **test que falla primero** (Red → Green → Refactor). Los tests no se modifican para hacerlos pasar.

**Numeración**: T801 en adelante (T301–T401 son del backend de la Iteración 2, T5xx de seguridad, T6xx de testing y T7xx del frontend).

## Formato: `- [ ] ID [P] [Historia] Descripción con ruta`

- **[P]**: se puede hacer en paralelo con la tarea anterior (archivos distintos, sin depender de tareas incompletas).
- **[US1]**, **[US3]**, **[US4]**: historias de [spec.md](./spec.md): US1 oferta de viaje, US3 calificación recibida, US4 M4 de solo lectura (el rol `servicio` no abre otras escrituras).
- Las de **test** dicen «Test (Red)»; las de **implementación**, «Impl (Green)» y nombran el test que cumplen.
- Rutas relativas a la raíz del repo. Los tests nuevos van en `backend/tests/`.

## PRs (todas contra `dev`)

Tamaño objetivo: 1000–1500 líneas de diff con tests por PR. Una PR por fila, con 3 commits (tests, implementación, `docs(specs)`).

| PR | Rama | Tareas | Historia | Depende de | Líneas (est.) |
|---|---|---|---|---|---|
| 1 | `feat/m3-oferta-viaje` | T801–T822 | US1, US4 | migración de Datos y seguridad para las tareas SQL (T818–T822) | 1400 |
| 2 | `feat/m3-calificacion-recibida` | T823–T839 | US3, US4 | PR 1 (necesita ofertas); migración para las tareas SQL (T835–T839) | 1200 |

```text
PR 1 ──► PR 2
```

- Las dos PRs avanzan con repositorios en memoria; las tareas SQL de cada una van al final y esperan la migración de Datos y seguridad ([#123](https://github.com/FRRe-DS/2026-15-TPI/issues/123)). La descripción de cada PR avisa la ventana mientras la migración no esté en `dev`.
- La calificación solo funciona con ofertas `ACEPTADO`; hasta que se decida cómo una oferta pasa a ese estado (#124), en las pruebas se cargan directo.
- Cada PR se abre desde `dev` ya actualizada.

## Dependencias con otros grupos

| Grupo | Qué necesita Backend | Hasta que llegue |
|---|---|---|
| Datos y seguridad | Migración y modelos de [data-model.md](./data-model.md): campos nuevos de `solicitud`, tabla `calificacion`, unicidades y seed | tareas SQL de las PRs 1 y 2 |
| Datos y seguridad | Cuenta técnica `servicio` compartida (#123) | verificación de punta a punta |
| Testing | Pruebas de contrato e integración de las dos operaciones (cierra el `xfail` de #111) | después de las PRs 1 y 2 |

---

## PR 1 — Oferta de viaje (US1) y rol `servicio` (US4)

**Objetivo**: M5 puede enviar una oferta a un conductor y el conductor la ve en su lista.

**Prueba independiente**: con token `servicio`, `POST /conductores/{id}/solicitudes` devuelve `201`; el conductor la lista como `PENDIENTE`.

### Tests (Red)

- [ ] T801 [P] [US1] Test (Red): en `backend/tests/unitarios/dominio/test_solicitud.py` cubrir `Solicitud.crear(...)`: `id_viaje` obligatorio (no admite `None`); latitud de −90 a 90 y longitud de −180 a 180 para origen y destino; dirección de hasta 300 caracteres y opcional; `tipo_servicio` válido; `vence_en` posterior a `ahora`; estado inicial `PENDIENTE` sin `respuesta` ni `hora_rta`. Y `mismos_datos(otra)`: verdadero solo si coinciden `id_solicitud_m5`, `id_viaje`, `tipo_servicio`, origen, destino y `vence_en`.
- [ ] T802 [P] [US1] Test (Red): en `backend/tests/unitarios/dominio/test_errores.py` (o el archivo de errores del dominio) cubrir `SolicitudDuplicada` y su mapeo `409 SOLICITUD_DUPLICADA` en `backend/tests/api/test_errores.py`.
- [ ] T803 [US1] Test (Red): crear `backend/tests/unitarios/aplicacion/test_crear_solicitud.py` con repositorios en memoria: crea `PENDIENTE` para un conductor `APROBADA` y `DISPONIBLE`; `NoEncontrado` si el conductor no existe; `ConductorNoHabilitado` si no está habilitado o no está `DISPONIBLE`; reenvío idéntico devuelve la existente sin crear otra; mismo `id_solicitud_m5` o mismo (conductor, `id_viaje`) con datos distintos lanza `SolicitudDuplicada`; el mismo `id_viaje` en otro conductor es válido; roles: solo `servicio`.
- [ ] T804 [P] [US1] Test (Red): en `backend/tests/api/test_solicitudes.py` cubrir `POST /api/v1/conductores/{id}/solicitudes`: `201` con el cuerpo del contrato 2.0.0; `201` idempotente; `409 SOLICITUD_DUPLICADA`; `422 CONDUCTOR_NO_HABILITADO`; `422 DATOS_INVALIDOS` (sin `id_viaje`, coordenadas fuera de rango, `tipo_servicio` desconocido, `vence_en` pasado); `404`; `400` con id no UUID o cuerpo mal formado; `401` sin token; `403` para `conductor` y `operador`.
- [ ] T805 [P] [US1] Test (Red): en `backend/tests/api/test_solicitudes.py` cubrir que `GET /conductores/{id}/solicitudes` devuelve `id_viaje`, `id_solicitud_m5`, `tipo_servicio`, `origen` y `destino` (cierra el `xfail` de `backend/tests/contrato/conftest.py`: dejar de tolerar esos cuatro campos).
- [ ] T806 [P] [US4] Test (Red): en `backend/tests/api/test_seguridad_servicio.py` agregar la fila «crear oferta»: `servicio` permitido, `conductor` y `operador` `403`; y que `servicio` sigue recibiendo `403` en `PATCH .../estado`, habilitaciones, documentación y alta de vehículo.
- [ ] T807 [P] [US1] Test (Red): en `backend/tests/api/test_paridad_rutas.py` sumar `("/api/v1/conductores/{id_conductor}/solicitudes", "post"): "crearSolicitudConductor"` a `ESPERADOS` y actualizar el conteo de `test_el_alcance_son_las_17_operaciones_del_contrato` (pasa de 17 a 18; `responderSolicitud` **no se toca**).

### Implementación (Green)

- [ ] T808 [US1] Impl (Green): en `backend/app/dominio/solicitud.py` agregar `PuntoViaje` (latitud −90..90, longitud −180..180, dirección opcional de hasta 300), los campos `id_solicitud_m5`, `tipo_servicio`, `origen`, `destino`, hacer `id_viaje` obligatorio, `Solicitud.crear(...)` y `mismos_datos(...)`. Reusar `TipoServicio` de `backend/app/dominio/vehiculo.py`. Cumple T801.
- [ ] T809 [P] [US1] Impl (Green): `SolicitudDuplicada` en `backend/app/dominio/errores.py` y `(SolicitudDuplicada, 409, "SOLICITUD_DUPLICADA")` en `MAPEO_ERRORES_DOMINIO` de `backend/app/api/errores.py`. Cumple T802.
- [ ] T810 [US1] Impl (Green): en `backend/app/aplicacion/puertos/repositorio_solicitudes.py` agregar `obtener_por_id_solicitud_m5(id)` y `obtener_por_conductor_y_viaje(id_conductor, id_viaje)`; implementarlos en el repositorio en memoria de `backend/tests/unitarios/fakes/repositorios_en_memoria.py`.
- [ ] T811 [US1] Impl (Green): crear `backend/app/aplicacion/casos_de_uso/crear_solicitud.py` (`CrearSolicitud`): acceso solo `servicio`, bloquea al conductor, valida habilitación y estado, busca duplicados y compara con `mismos_datos`, guarda. Cumple T803. Agregar `ROLES_SOLO_SERVICIO` en `backend/app/aplicacion/politicas/acceso.py`.
- [ ] T812 [US1] Impl (Green): en `backend/app/api/esquemas/solicitud.py` agregar `PuntoViaje`, `SolicitudCreate` (los 6 campos obligatorios del contrato) y ampliar `Solicitud` con los campos nuevos (`id_viaje` obligatorio) y `solicitud_desde_dominio`. Cumple T805.
- [ ] T813 [US1] Impl (Green): en `backend/app/api/seguridad.py` agregar `requerir_servicio`; en `backend/app/api/dependencias.py` agregar `obtener_caso_crear_solicitud`; en `backend/app/api/routers/solicitudes.py` agregar `POST /conductores/{id_conductor}/solicitudes` (`crearSolicitudConductor`, status `201`). Cumple T804, T806 y T807.
- [ ] T814 [US1] Refactor: preparar el retiro de la tolerancia al `xfail` de `backend/tests/contrato/conftest.py` (se aplica en T821, cuando el seed migrado trae los campos).
- [ ] T815 [P] [US1] Actualizar el `README.md` (tabla de operaciones y roles) con la oferta de M5 y su rol.

- [ ] T816 [P] [US4] Test (verificación): en `backend/tests/api/test_seguridad_servicio.py` confirmar que `servicio` sigue leyendo listado, conductor, estado y ubicación (`200`) con las rutas de M4 tras sumar la escritura de la oferta.
- [ ] T817 [US1] Correr `ruff check` y `ruff format` sobre `backend/` y la suite sin e2e antes del commit de implementación.

### SQL (esperan la migración de Datos y seguridad)

- [ ] T818 [US1] Test (Red): en `backend/tests/integracion/solicitudes/test_solicitudes_pg.py` cubrir contra PostgreSQL real: alta con los campos nuevos, `obtener_por_id_solicitud_m5`, `obtener_por_conductor_y_viaje`, `IntegrityError` por `id_solicitud_m5` repetido y por (conductor, `id_viaje`) repetido traducido a `SolicitudDuplicada` (con `nombre_de_restriccion` y `flush_aislado`), y dos pedidos idénticos simultáneos que dejan una sola fila.
- [ ] T819 [US1] Impl (Green): en `backend/app/infraestructura/repositorios/sql_solicitudes.py` mapear los campos nuevos (`a_dominio`, `_copiar_a_fila`), implementar las dos búsquedas y traducir las violaciones de unicidad. Cumple T818. Depende de los modelos de `backend/app/infraestructura/db/modelos.py` que entrega Datos y seguridad.
- [ ] T820 [US1] Test (Red) e Impl (Green): en `backend/tests/integracion/test_casos_de_uso_sql.py` cubrir `CrearSolicitud` de punta a punta con la unidad de trabajo SQL (alta, reenvío idéntico, duplicado).
- [ ] T821 [P] [US1] Verificar que el seed de Datos y seguridad trae ofertas con los campos nuevos (`infra/seed/cargar_datos.py`); si falta algo, pedirlo por [#123](https://github.com/FRRe-DS/2026-15-TPI/issues/123), sin editar el seed. Con eso, sacar de `backend/tests/contrato/conftest.py` la tolerancia al `xfail` por los campos de ofertas de M5 (#111) y comprobar que la prueba de contrato corre y pasa.
- [ ] T822 [US1] Abrir la PR con 3 commits y la advertencia de ventana: hasta que la migración esté en `dev`, la oferta solo funciona con repositorios en memoria y el contrato de la API real falla. Correr `ruff`, `code-reviewer` y aplicar hallazgos sin publicar el review.

---

## PR 2 — Calificación recibida (US3) y roles (US4)

**Objetivo**: M6 registra la calificación de un viaje y el conductor actualiza su promedio.

**Prueba independiente**: con una oferta `ACEPTADO`, `POST /conductores/{id}/calificaciones` devuelve `201` y `GET /conductores/{id}` muestra el promedio nuevo.

### Tests (Red)

- [ ] T823 [P] [US3] Test (Red): crear `backend/tests/unitarios/dominio/test_calificacion.py`: `Calificacion.crear(...)` exige `puntaje` entero de 1 a 5 (rechaza 0, 6, `2.5`, `True`) e `id_viaje`.
- [ ] T824 [P] [US3] Test (Red): en `backend/tests/unitarios/dominio/test_conductor.py` cubrir `Conductor.registrar_calificacion(puntaje)`: suma el puntaje y una unidad; el promedio se recalcula; rechaza fuera de 1 a 5 sin cambiar los totales.
- [ ] T825 [P] [US3] Test (Red): `CalificacionDuplicada` y su mapeo `409 CALIFICACION_DUPLICADA` en `backend/tests/api/test_errores.py`.
- [ ] T826 [US3] Test (Red): crear `backend/tests/unitarios/aplicacion/test_calificar_conductor.py` con fakes: registra con oferta `ACEPTADO` y suma al conductor; `NoEncontrado` sin oferta `ACEPTADO` de ese conductor para ese `id_viaje` (inexistente, `PENDIENTE`, `RECHAZADO` o de otro conductor); reenvío con el mismo puntaje devuelve la existente sin sumar; otro puntaje lanza `CalificacionDuplicada` sin cambiar totales; acceso solo `servicio`; bloquea al conductor.
- [ ] T827 [P] [US3] Test (Red): crear `backend/tests/api/test_calificaciones.py`: `201` con `{ id, id_viaje, id_conductor, puntaje, fecha }`; `201` idempotente; `409`; `404`; `422 DATOS_INVALIDOS` (puntaje fuera de 1..5 o no entero, `id_viaje` ausente o no UUID); `400` con id de path no UUID; `401`; `403` para `conductor` y `operador`.
- [ ] T828 [P] [US4] Test (Red): en `backend/tests/api/test_seguridad_servicio.py` agregar la fila «calificar»: `servicio` permitido, `conductor` y `operador` `403`; y en `backend/tests/api/test_paridad_rutas.py` sumar `calificarConductor` y actualizar el conteo (de 18 a 19).

### Implementación (Green)

- [ ] T829 [US3] Impl (Green): crear `backend/app/dominio/calificacion.py` y `Conductor.registrar_calificacion` en `backend/app/dominio/conductor.py` (valida 1..5, suma y cuenta). Cumple T823 y T824.
- [ ] T830 [P] [US3] Impl (Green): `CalificacionDuplicada` en `backend/app/dominio/errores.py` y su mapeo en `backend/app/api/errores.py`. Cumple T825.
- [ ] T831 [US3] Impl (Green): crear `backend/app/aplicacion/puertos/repositorio_calificaciones.py` (`guardar`, `obtener_por_viaje`), sumar `calificaciones` a `backend/app/aplicacion/puertos/unidad_de_trabajo.py`, agregar `obtener_aceptada_por_conductor_y_viaje` a `repositorio_solicitudes.py` y sus fakes en `backend/tests/unitarios/fakes/repositorios_en_memoria.py`.
- [ ] T832 [US3] Impl (Green): crear `backend/app/aplicacion/casos_de_uso/calificar_conductor.py` (`CalificarConductor`) con el flujo de T826 en una sola transacción. Cumple T826.
- [ ] T833 [US3] Impl (Green): crear `backend/app/api/esquemas/calificacion.py` (`CalificacionConductorRequest`: `puntaje` entero de 1 a 5; `CalificacionConductor`), el router `backend/app/api/routers/calificaciones.py` (`POST /conductores/{id_conductor}/calificaciones`, `calificarConductor`, status `201`, `requerir_servicio`), `obtener_caso_calificar_conductor` en `backend/app/api/dependencias.py` y registrarlo en `backend/app/api/main.py`. Cumple T827 y T828.
- [ ] T834 [P] [US3] Actualizar `README.md` (operación y rol de M6) y comprobar que `puntaje_promedio` y `cantidad_calificaciones` ya salen en las respuestas de conductor sin cambios.

### SQL (esperan la migración de Datos y seguridad)

- [ ] T835 [US3] Test (Red): crear `backend/tests/integracion/repositorios/test_calificaciones_pg.py`: alta, `obtener_por_viaje`, unicidad de `id_viaje` traducida a `CalificacionDuplicada`, CHECK de `puntaje` 1..5.
- [ ] T836 [US3] Impl (Green): crear `backend/app/infraestructura/repositorios/sql_calificaciones.py`, agregarlo a `backend/app/infraestructura/repositorios/sql_unidad_de_trabajo.py` y a `backend/app/infraestructura/db/modelos.py` solo si Datos y seguridad no lo entregó. Cumple T835.
- [ ] T837 [US3] Test (Red) e Impl (Green): en `backend/tests/integracion/concurrencia/` crear `test_calificaciones_concurrentes.py`: 20 calificaciones de viajes distintos al mismo conductor en simultáneo suman 20 en `cantidad_calificaciones` y el promedio coincide; el mismo `id_viaje` enviado 10 veces en simultáneo deja una sola fila y suma una vez.
- [ ] T838 [US3] Impl (Green): implementar en `sql_solicitudes.py` `obtener_aceptada_por_conductor_y_viaje` (y su test en `backend/tests/integracion/solicitudes/test_solicitudes_pg.py`).
- [ ] T839 [US3] Abrir la PR con 3 commits y la advertencia de ventana (sin migración la calificación no persiste). Correr `ruff`, `code-reviewer` y aplicar hallazgos sin publicar el review.

---

---

## Dependencias y orden de ejecución

- **PR 1** no depende de otras PRs y solo avanza hasta T817 sin la migración.
- **PR 2** depende de la PR 1 (ofertas) y comparte `requerir_servicio` y `ROLES_SOLO_SERVICIO`.
- Dentro de cada PR: tests (Red) → implementación (Green) → SQL → documentación y cierre. Las tareas con `[P]` de una misma sección tocan archivos distintos.

### Ejemplo de paralelo

```text
PR 1:  T801  T802  T804  T805  T806  T807     (tests, archivos distintos)
```

## Estrategia de implementación

1. **MVP**: PR 1. M5 ya puede enviar ofertas y el conductor las ve.
2. **Incremental**: PR 2 (calificación). Se demuestra sola con el [quickstart](./quickstart.md), escenarios 1, 2, 4 y 5.
3. Lo demás espera la decisión de [#124](https://github.com/FRRe-DS/2026-15-TPI/issues/124).

## Resumen

- **Tareas totales**: 39 (T801–T839).
- **Por PR**: PR 1 = 22, PR 2 = 17.
- **Por historia**: US1 = 20, US3 = 16, US4 = 3, sin historia = 0.
- **Independencia**: cada historia se prueba sola con su «Prueba independiente».
