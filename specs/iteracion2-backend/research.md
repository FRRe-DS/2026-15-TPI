# Investigación: Iteración 2 — Backend de M3

Decisiones técnicas con su justificación. El stack y las versiones son los de la [Iteración 1](../iteracion1/research.md) y no cambian: no se agregan dependencias nuevas. Todo lo que sigue se resolvió a partir del [spec.md](./spec.md), del contrato `docs/contract/openapi.yaml` (3.0.0) y del código de `dev`.

## Decisiones de diseño

### 1. Concurrencia: bloqueo de fila del conductor

- **Decisión**: `PATCH /conductores/{id_conductor}/estado` abre una transacción y llama a `bloquear_conductor` (`SELECT ... FOR UPDATE`, ya existente). Las altas de calificación bloquean al conductor para actualizar sus totales. No hay aceptación/rechazo de solicitudes en M3, así que no se bloquean filas de `solicitud`.
- **Motivo**: serializa los cambios del mismo conductor sin agregar columnas ni mecanismos nuevos. El contrato 3.0.0 sacó `POST /solicitudes/{id_solicitud}` (SC-011 ya no aplica).
- **Alternativas**: bloqueo optimista con columna de versión (obliga a reintentos y a una columna más) y nivel de aislamiento serializable (más caro y con reintentos por fallas de serialización).

### 2. Idempotencia de la finalización de viaje *(retirada)*

- Se retiró con el contrato 3.0.0, que sacó `POST /integraciones/m6/.../finalizacion`. Ya no hay tabla `viaje_finalizado` ni idempotencia por `id_viaje`. El número se conserva para no cambiar las referencias.

### 3. Pedidos de M4 más viejos que el último cambio *(retirada)*

- Se retiró con el contrato 3.0.0, que sacó `PATCH /integraciones/m4/.../disponibilidad`. Ya no hay comparación de `actualizado` contra un pedido externo ni riesgo de reloj desfasado. `fecha_ultimo_cambio_estado` sigue existiendo solo para devolver `actualizado`.

### 4. Cálculo de `puntaje_promedio`

- **Decisión**: el conductor guarda `suma_puntajes` y `cantidad_calificaciones` (enteros). `puntaje_promedio = suma / cantidad`, calculado en el dominio con `Decimal`, redondeado a 2 decimales (mitad hacia arriba) y expuesto como número; `null` si la cantidad es 0.
- **Escritura**: `POST /conductores/{id_conductor}/calificaciones` y `POST /conductores/{id_conductor}/calificaciones-cliente` son idempotentes por viaje. Al registrar la calificación del conductor se suma al total; la calificación al cliente no modifica el promedio.
- **Motivo**: no se guarda un promedio derivado que pueda quedar inconsistente, y los enteros no tienen errores de punto flotante.
- **Alternativas**: guardar el promedio (se desincroniza si alguien escribe los totales) y calcularlo en cada lectura desde `calificacion` (más costoso y obliga a un índice por conductor; las columnas agregadas evitan el cálculo por fila del listado).

### 5. Reglas del estado del conductor en un solo lugar del dominio

- **Decisión**: el conductor tiene un único campo `estado` con cuatro valores (`DESCONECTADO`, `CONECTADO`, `DISPONIBLE`, `OCUPADO`) que reemplaza a `conectado` y `disponible`. Un módulo `dominio/disponibilidad.py` concentra la regla "puede quedar `DISPONIBLE`" (conductor `APROBADA`, vehículo activo existente y `APROBADA`) y la función que aplica un cambio de estado. La usa `actualizar_estado_conductor`.
- **Quién asigna cada valor**: el conductor o el operador piden `DESCONECTADO`, `CONECTADO` o `DISPONIBLE` con `PATCH /estado`. `OCUPADO` lo pide la app del conductor con el mismo endpoint después de aceptar una oferta en M5; solo es válido desde `DISPONIBLE`. Ningún otro módulo escribe el estado: si M4 o M6 necesitan marcarlo, hay que acordar una operación de escritura con ellos.
- **Resultados**:

| Situación | Resultado |
|---|---|
| Pide `DISPONIBLE` y no cumple la regla | `ConductorNoHabilitado` (`422`) y no cambia nada |
| Pide `DISPONIBLE` estando `DESCONECTADO` o `OCUPADO` y cumple la regla | queda `DISPONIBLE` (conecta o libera) |
| Pide `DESCONECTADO` o `CONECTADO` | queda en ese estado, desde cualquier estado |
| Pide `OCUPADO` estando `DISPONIBLE` | queda `OCUPADO` |
| Pide `OCUPADO` desde otro estado | `DatosInvalidos` (`422`) |
| Quita el vehículo activo (`null`) estando `DISPONIBLE` | pasa a `CONECTADO` |
| Cambia a un vehículo activo no `APROBADA` estando `DISPONIBLE` | pasa a `CONECTADO` |
| Vehículo activo inexistente o de otro conductor | `NoEncontrado` (`404`) |
| El pedido no cambia ningún valor | no cambia `actualizado` |

- **Motivo**: una regla escrita una sola vez evita contradicciones y se prueba con tests unitarios sin base. Con un solo campo no existen combinaciones imposibles como "disponible pero desconectado".
- **Supuesto del plan, a confirmar con el equipo**: pedir `DISPONIBLE` desde `DESCONECTADO` conecta y deja disponible en un paso.
- **`actualizado`**: cambia solo cuando cambia el estado o el vehículo activo; no cambia por actualizar solo la ubicación (FR-025).

### 6. Ubicación simulada fija

- **Decisión**: el caso de uso `actualizar_estado_conductor` recibe la coordenada simulada como dato inyectado. Si el conductor pasa de `DESCONECTADO` a otro estado, no tiene ubicación y el pedido no trae `latitud` y `longitud`, se le asigna esa coordenada con `fecha_act_ubic` igual a la hora del servidor. Después, las actualizaciones sin ubicación no la tocan.
- **Coordenada y configuración**: por defecto `-27.4511, -58.9867` (la del ejemplo del contrato). Se configura con `UBICACION_SIMULADA_LATITUD` y `UBICACION_SIMULADA_LONGITUD` en la configuración de la API, con ese valor por defecto. No son secretos.
- **Motivo**: la regla vive en la lógica (testeable con valores fijos) y el valor en la configuración (cambiable sin tocar el código). La coordenada nunca es `0,0`.
- **Alternativa**: leer la variable de entorno dentro del dominio (rompe el aislamiento de la capa).

### 7. Solicitud vencida

- **Decisión**: `Solicitud.estado_efectivo(ahora)` devuelve `VENCIDA` si el estado guardado es `PENDIENTE` y `ahora > vence_en`; si no, devuelve el estado guardado. `ahora` sale del puerto `Reloj` ya existente, de modo que los tests lo fijan. Responder hasta `vence_en` inclusive es válido.
- **Filtro del listado**: se aplica sobre el estado efectivo, en el caso de uso. El repositorio devuelve todas las solicitudes del conductor y el caso de uso las filtra. Una solicitud `PENDIENTE` ya vencida aparece como `VENCIDA` y no como `PENDIENTE`.
- **Motivo**: no hace falta un proceso que marque las vencidas y la regla queda en el dominio. El volumen por conductor es chico.
- **Alternativa**: filtrar en SQL con `ahora` como parámetro (más rápido con muchas filas, más difícil de probar; se retoma si el volumen crece).

### 8. Acceso por rol y acceso propio del conductor

- **Decisión**: una política pura `aplicacion/politicas/acceso.py` recibe los roles del token, el `id_conductor` del token, el del recurso y qué roles puede cada operación, y lanza `AccesoProhibido` o `SinPermisos`. La API la envuelve en dependencias de FastAPI reutilizables en `api/seguridad.py`.
- **Reglas**:
  - El identificador del conductor sale del claim `id_conductor` del token, nunca del cuerpo ni de la consulta (FR-040).
  - Un token de conductor sin un `id_conductor` con formato UUID recibe `403` en cualquier operación sobre un conductor. Igual que `id_operador`, un valor booleano no es válido.
  - La política se evalúa **antes** de buscar el recurso. Un conductor que pide el `id` de otro recibe `403` aunque ese conductor no exista, para que no pueda sondear qué ids existen.
  - Si el token trae varios roles se permite lo que permita cualquiera de ellos.
  - La matriz completa está en [contracts/token-jwt.md](./contracts/token-jwt.md).
- **Ofertas y calificaciones**: la política compara el `id_conductor` de la ruta con el del token. Un conductor no puede listar conductores ni escribir ofertas; el rol `servicio` de M5 y M2 puede. Una calificación de cliente con `id_conductor` ajeno, pedida por un conductor, da `403`.
- **Motivo**: la regla pura se prueba sin servidor y las dependencias evitan repetir el chequeo en cada router.
- **Alternativa**: un middleware que revise la ruta (más difícil de ajustar por operación y de leer).

### 9. Cuándo un tipo de servicio queda habilitado

- **Decisión**: la columna `vehiculo_tipo_servicio.habilitado` se mantiene sincronizada con la habilitación del vehículo, dentro de la acción de habilitación que ya existe (misma transacción y mismo bloqueo): al **aprobar** un vehículo se habilitan todos sus tipos de servicio, y al **suspender** o **rechazar** se deshabilitan. Observar no los toca.
- **Motivo**: el contrato no tiene un endpoint para habilitar un tipo de servicio por separado, y el spec pide que `habilitado` deje de estar siempre en falso. Esta es la forma de cumplirlo sin agregar un endpoint fuera del contrato (constitución, principio IV).
- **Es un supuesto nuevo del plan** que no estaba en el spec: se agrega a sus *Supuestos* y hay que confirmarlo con el equipo. Si hace falta habilitar tipos de servicio de forma independiente, requiere un cambio de contrato.
- **Alternativa**: derivar `habilitado` al leer a partir de la habilitación del vehículo, sin tocar la columna (funciona hoy, pero la columna queda sin uso y confunde a quien lea la base).

### 10. Filtro `tipo_servicio` del listado

- **Decisión**: devuelve los conductores que tienen **al menos un vehículo** con ese tipo de servicio habilitado. Es la misma forma en que `tipo_vehiculo` filtra hoy (cualquier vehículo del conductor).
- **Motivo**: mantiene una sola semántica entre los dos filtros de vehículo. `latitud` y `longitud` siguen aceptándose y no filtran ni ordenan.
- **Alternativa**: usar solo el vehículo activo (más preciso para M4, pero distinta a `tipo_vehiculo` y deja afuera a los conductores sin vehículo activo marcado).

### 11. Idempotencia de ofertas y calificaciones

- **Ofertas**: `POST /solicitudes/ofertas/lotes` recibe `LoteOfertas` de M5. La inserción usa `oferta_id` como clave: un reenvío idéntico no cambia nada y devuelve `200` con `ofertas_recibidas`; el mismo UUID con otros datos responde `409 SOLICITUD_DUPLICADA`. Un lote nuevo con `vence_en` pasado responde `422 DATOS_INVALIDOS`; un reenvío idéntico conserva el vencimiento original.
- **Calificaciones**: `id_viaje` es la clave de idempotencia de `calificacion`; `(id_conductor, id_viaje)` lo es de `calificacion_cliente`. Un reenvío idéntico devuelve la fila existente; un puntaje o comentario distinto responde `409 CALIFICACION_DUPLICADA`.
- **Motivo**: M5 y M2 pueden reintentar sin duplicar ofertas ni puntajes. No se agrega un campo de versión ni un estado de respuesta en M3.

### 12. Cobertura

- **Propuesta**: subir el umbral de `--cov-fail-under` de 65 a **70** una vez integradas las PRs de lógica. La lógica nueva es casi toda dominio y casos de uso con tests unitarios, donde la cobertura es alta y barata.
- **Quién lo aplica**: el cambio está en `.github/workflows/ci.yml`, que es del grupo de Testing; se les pide en la integración de planificaciones. Backend entrega cada PR sin bajar del umbral vigente.

### 13. Tamaño de las PRs

- **Regla**: cada PR toca una sola responsabilidad. Las estimaciones del plan quedan por debajo de 600 líneas de diff con tests; una PR que llegue a **1500–2000 líneas** sigue siendo aceptable y no hace falta partirla, pero por encima de eso se parte. La pantalla (Frontend) y los volcados generados no cuentan para este límite, pero este plan no los incluye.
- **Motivo**: las PRs grandes se revisan peor. Este plan separa dominio, puertos, casos de uso, repositorios y routers, y cada grupo de casos de uso tiene su PR de lógica y su PR de servidor.

### 14. Cambios de contrato y versión

- **Versión de la API**: pasa de `1.0.0` a `3.0.0` en la aplicación, igual que el contrato.
- **Contrato**: `docs/contract/openapi.yaml` es la copia exacta de `origin/feat/contrato-3-0-0`. Tiene 19 operaciones, `estado`, ofertas de M5 y calificaciones de M2. No incluye las integraciones de M4 y M6. La descripción de `bearerAuth` ya distingue los roles y los claims UUID.

### 15. IDs UUID derivados

- **Decisión**: todas las PK/FK son `UUID`. La migración y el seed usan el mismo helper `id_uuid_legacy(tabla, id_antiguo)`, basado en `uuid5`; los valores nuevos pueden usar `gen_random_uuid()`. Los claims `id_conductor` e `id_operador` del realm son cadenas con formato UUID, no enteros.
- **Motivo**: M5 y M2 envían UUIDs y el contrato los declara `format: uuid`. Derivar los IDs históricos permite que los datos viejos y el seed mantengan la misma identidad sin tablas de mapeo.
- **Riesgo operativo**: si una base ya sembrada tiene UUIDs aleatorios, los claims del realm no coinciden con esos registros. Hay que migrar o reconciliar esa base antes de usar tokens con claims derivados.
- **Frontend**: los IDs de conductores y vehículos viajan como `string`; no se agregan pantallas ni conversions a número.

## Riesgos

| Riesgo | Mitigación |
|---|---|
| Las PRs de repositorios SQL esperan la migración y los modelos de Datos y seguridad | La lógica y el servidor avanzan con repositorios en memoria; las PRs SQL se abren cuando esa migración está en `dev` |
| Los nombres de tablas y columnas pueden cambiar en Datos y seguridad | El [data-model.md](./data-model.md) es la interfaz acordada; cualquier cambio se avisa y se actualiza ahí primero |
| El realm no coincide con los UUIDs de una base ya sembrada | El realm usa los UUIDs derivados del seed y de la migración; reconciliar la base antes de emitir tokens con esos claims |
| El código de la Iteración 1 todavía usa `conectado` y `disponible` | La migración 3.0.0 los reemplaza por `estado`; hasta entonces el contrato y el código difieren |
| M4 o M6 pueden necesitar escribir el estado | Hoy no hay operación para eso; se acuerda con ellos y, si hace falta, se suma al contrato |
