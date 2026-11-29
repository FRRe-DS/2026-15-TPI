# Contrato interno: casos de uso y puertos (ampliación)

Punto de sincronización entre el **Stack 1** (lógica) y el **Stack 2** (servidor HTTP). Amplía el [contrato de la Iteración 1](../../iteracion1/contracts/casos-de-uso.md), cuyas reglas comunes siguen vigentes: el servidor solo llama a casos de uso, la lógica nunca importa FastAPI ni SQLAlchemy, y un vehículo que no es del conductor indicado se trata como `NoEncontrado`. Cualquier cambio de firma se acuerda entre ambos stacks y se hace en su propia PR.

Los nombres de entrada y salida coinciden con los esquemas de `docs/contract/openapi.yaml`.

## Casos de uso nuevos (`backend/app/aplicacion/casos_de_uso/`)

| # | Endpoint | Caso de uso | Entrada | Salida | Errores de dominio |
|---|---|---|---|---|---|
| 1 | `GET .../vehiculos/{id_vehiculo}/tipos-servicio` | `listar_tipos_servicio_vehiculo` | `id_conductor`, `id_vehiculo` | lista de `TipoServicioHabilitado` | `NoEncontrado` |
| 2 | `POST .../vehiculos/{id_vehiculo}/documentacion` | `registrar_documento_vehiculo` | `id_conductor`, `id_vehiculo`, `DocumentoVehiculoCreate` | `DocumentoVehiculo` | `NoEncontrado`, `DatosInvalidos` (422) |
| 3 | `GET /conductores/{id}/estado` | `obtener_estado_conductor` | `id_conductor` | `EstadoConductor` | `NoEncontrado` |
| 4 | `PATCH /conductores/{id}/estado` | `actualizar_estado_conductor` | `id_conductor`, `EstadoConductorRequest` | `EstadoConductor` | `NoEncontrado`, `DatosInvalidos` (400 si el valor no es un estado válido), `ConductorNoHabilitado` (422 para `OCUPADO` desde otro estado) |
| 5 | `GET /conductores/{id}/ubicacion` | `obtener_ubicacion_conductor` | `id_conductor` | `UbicacionConductor` | `NoEncontrado` |
| 6 | `GET /conductores/{id}/solicitudes` | `listar_solicitudes_conductor` | `id_conductor`, `estado?` | lista de `Solicitud` | `NoEncontrado` |
| 7 | `POST /solicitudes/ofertas/lotes` | `recibir_ofertas` | `LoteOfertas` | `ResultadoLoteOfertas` | `SolicitudDuplicada` (409), `DatosInvalidos` (422) |
| 8 | `POST /conductores/{id}/calificaciones` | `registrar_calificacion` | `id_conductor`, `CalificacionConductorRequest` | `CalificacionConductor` | `CalificacionDuplicada` (409), `DatosInvalidos` (422) |
| 9 | `POST /conductores/{id}/calificaciones-cliente` | `registrar_calificacion_cliente` | `id_conductor`, `CalificacionClienteRequest` | `CalificacionCliente` | `CalificacionDuplicada` (409), `DatosInvalidos` (422) |

### Reglas de cada caso de uso

- **`actualizar_estado_conductor`**: bloquea al conductor, valida el vehículo activo pedido (`NoEncontrado` si no es suyo), aplica el cambio con las reglas de [research.md](../research.md) (decisión 5), asigna la ubicación simulada si corresponde (decisión 6) y guarda `fecha_ultimo_cambio_estado` solo si cambió el estado o el vehículo activo. Si vienen `latitud` y `longitud`, `fecha_act_ubic` es la hora del `Reloj`. `OCUPADO` solo se acepta desde `DISPONIBLE`; desde otro estado responde `422 CONDUCTOR_NO_HABILITADO`.
- **`listar_solicitudes_conductor`**: lee todas las solicitudes del conductor, calcula el estado efectivo con el `Reloj` y aplica el filtro `estado` sobre ese estado.
- **`recibir_ofertas`**: valida el lote de M5 (IDs únicos, hasta 50 ofertas y `vence_en` futuro si no es reenvío), lo guarda entero y devuelve `ofertas_recibidas`. El mismo `oferta_id` con datos iguales es un reenvío; con datos distintos responde `SolicitudDuplicada`.
- **`registrar_calificacion`**: guarda el puntaje de M2 por `id_viaje`, actualiza los totales del conductor y devuelve la calificación existente si es un reenvío idéntico.
- **`registrar_calificacion_cliente`**: guarda el puntaje y el comentario opcional del conductor por `(id_conductor, id_viaje)`. No modifica el promedio del conductor.
- **`registrar_documento_vehiculo`**: exige que el vehículo sea del conductor, valida el documento (`DatosInvalidos` si el vencimiento no es posterior a la emisión) y devuelve el estado calculado.
- **`listar_tipos_servicio_vehiculo`**: devuelve cada tipo del vehículo con su `habilitado`.

## Casos de uso existentes que cambian

| Caso de uso | Cambio | Entrada nueva | Salida nueva |
|---|---|---|---|
| `listar_conductores` | filtra por `estado` (reemplaza a `disponible`) y por `tipo_servicio`; `latitud` y `longitud` no se pasan (se ignoran en el servidor) | `estado?`, `tipo_servicio?` | los conductores incluyen `estado` (en lugar de `conectado` y `disponible`), `puntaje_promedio`, `cantidad_calificaciones` e `id_vehiculo_activo` |
| `obtener_conductor` | sin cambios de firma | — | ídem (con `estado`) |
| `obtener_vehiculo` | incluye los documentos del vehículo con estado calculado | — | `Vehiculo` con `documentos` |
| `accionar_habilitacion_vehiculo` | al aprobar, habilita los tipos de servicio; al suspender o rechazar, los deshabilita (decisión 9) | — | — |
| `crear_conductor` y demás de la Iteración 1 | sin cambios | — | — |

## Dominio nuevo (`backend/app/dominio/`)

| Módulo | Contenido |
|---|---|
| `conductor.py` (cambia) | `estado` (enum `EstadoConductor` con `DESCONECTADO`, `CONECTADO`, `DISPONIBLE`, `OCUPADO`) reemplaza a `conectado` y `disponible`; campos nuevos: `id_vehiculo_activo`, `fecha_ultimo_cambio_estado`, `fecha_alta` (solo lectura: la asigna la base en el alta y es el valor de `actualizado` mientras el estado nunca cambió), `suma_puntajes`, `cantidad_calificaciones`; propiedad `puntaje_promedio` (decisión 4, solo lectura) |
| `disponibilidad.py` (nuevo) | Regla "puede quedar `DISPONIBLE`", transición a `OCUPADO` pedida desde `DISPONIBLE` y función que aplica un cambio de estado (decisión 5) |
| `solicitud.py` (nuevo) | Entidad, enum `EstadoSolicitud` (`PENDIENTE`, `VENCIDA`) y `estado_efectivo(ahora)` |
| `calificacion.py` (nuevo) | Entidades de calificación al conductor y al cliente, con validación de puntaje 1 a 5 y comentario opcional |
| `documento_vehiculo.py` (nuevo) | Entidad y enum `TipoDocumentoVehiculo` (`SEGURO`, `CEDULA_VERDE`, `VTV`), con las mismas validaciones del documento del conductor |
| `errores.py` (cambia) | `AccesoProhibido`, `RolNoAutorizado`, `SolicitudDuplicada`, `CalificacionDuplicada`, `ConductorNoHabilitado` |

## Puertos (`backend/app/aplicacion/puertos/`)

| Puerto | Responsabilidad | Cambio |
|---|---|---|
| `RepositorioConductores` | `listar` suma `estado` (en lugar de `disponible`) y `tipo_servicio`; guardar persiste `estado` y los campos nuevos | cambia |
| `RepositorioSolicitudes` | `listar_por_conductor` y `guardar_lote` idempotente por `oferta_id` | nuevo |
| `RepositorioCalificaciones` | `guardar`, `obtener_por_viaje` y `guardar_cliente` | nuevo |
| `RepositorioDocumentosVehiculo` | `guardar`, `listar_por_vehiculo` y `listar_por_vehiculos` (por lote) | nuevo |
| `UnidadDeTrabajo` | Suma `solicitudes`, `calificaciones` y `documentos_vehiculo` | cambia |
| `Reloj` | Sin cambios | — |

## Política de acceso (`backend/app/aplicacion/politicas/acceso.py`)

Función pura que recibe los roles del token, el `id_conductor` del token, el `id_conductor` del recurso y los roles que la operación admite, y lanza `AccesoProhibido` (id de otro conductor) o `RolNoAutorizado` (rol no admitido). Reglas completas y matriz por endpoint: [token-jwt.md](./token-jwt.md). No importa FastAPI ni JWT.

## Configuración (`backend/app/api/configuracion.py`)

| Variable | Obligatoria | Valor por defecto | Uso |
|---|---|---|---|
| `UBICACION_SIMULADA_LATITUD` | no | `-27.4511` | Ubicación simulada fija (decisión 6) |
| `UBICACION_SIMULADA_LONGITUD` | no | `-58.9867` | ídem |

Se agregan a `infra/.env.example` en la PR de Datos y seguridad que toque ese archivo; no son secretos.

## Servidor (Stack 2)

El servidor entrega a los casos de uso el reloj y la ubicación simulada inyectados, traduce los errores según [errores.md](./errores.md), y aplica las dependencias de acceso de [token-jwt.md](./token-jwt.md). `latitud` y `longitud` del listado se siguen validando en rango y se descartan antes de llamar al caso de uso.
