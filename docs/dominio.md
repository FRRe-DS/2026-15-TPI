# Modelo de Dominio y Reglas de Negocio — Módulo M3

> **Módulo M3 — Conductores y Vehículos | Grupo 15**
>
> **Versión del Contrato OpenAPI:** `v3.0.1`
>
> **Fecha de actualización:** Diciembre 2026

## Índice

* [1. Lenguaje Ubicuo (Ubiquitous Language)](#1-lenguaje-ubicuo-ubiquitous-language)

  * [1.1 Glosario del Dominio](#11-glosario-del-dominio)

* [2. Modelo Táctico DDD: Entidades, Agregados y Value Objects](#2-modelo-táctico-ddd-entidades-agregados-y-value-objects)

  * [2.1 Fronteras del Agregado Raíz (`Conductor`)](#21-fronteras-del-agregado-raíz-conductor)

  * [2.2 Objetos de Valor Inmutables (`Value Objects`)](#22-objetos-de-valor-inmutables-value-objects)

  * [2.3 Diagrama UML de Clases del Dominio](#23-diagrama-uml-de-clases-del-dominio)

* [3. Motor de Elegibilidad (`EvaluadorElegibilidad`)](#3-motor-de-elegibilidad-evaluadorelegibilidad)

  * [3.1 Las 7 Reglas de Negocio de Habilitación](#31-las-7-reglas-de-negocio-de-habilitación)

  * [3.2 Determinismo y Trazabilidad de Rechazos](#32-determinismo-y-trazabilidad-de-rechazos)

* [4. Máquinas de Estado y Ciclo de Vida Operativo](#4-máquinas-de-estado-y-ciclo-de-vida-operativo)

  * [4.1 Estados Administrativos vs. Estados Operativos](#41-estados-administrativos-vs-estados-operativos)

  * [4.2 Matriz de Transiciones Válidas](#42-matriz-de-transiciones-válidas)

  * [4.3 Diagrama UML de Estados del Conductor](#43-diagrama-uml-de-estados-del-conductor)

* [5. Reglas de Reputación y Cálculo Incremental de Calificaciones](#5-reglas-de-reputación-y-cálculo-incremental-de-calificaciones)

* [6. Catálogo de Excepciones de Dominio](#6-catálogo-de-excepciones-de-dominio)

## 1. Lenguaje Ubicuo (Ubiquitous Language)

### 1.1 Glosario del Dominio

El núcleo de M3 (`backend/app/dominio/`) modela con precisión el vocabulario compartido entre el equipo de desarrollo, operaciones de flota y los módulos externos (M1–M6):

| Término del Dominio | Definición Precisa |
| :--- | :--- |
| **Conductor** | Persona física vinculada a una cuenta de usuario (`usuario_id` en M1) que presta el servicio de transporte mediante un vehículo habilitado. |
| **Habilitación Administrativa** | Estado booleano (`habilitado`) otorgado por un `ADMIN` tras verificar que el conductor cumple con la totalidad de las reglas legales, documentales y técnicas. |
| **Estado Operativo** | Disponibilidad en tiempo real del conductor para recibir o ejecutar viajes (`desconectado`, `disponible`, `en_viaje`). |
| **Conductor Elegible** | Conductor que simultáneamente posee `habilitado = True`, `estado_operativo = 'disponible'`, toda su documentación vigente y una ubicación GPS reciente dentro del radio de búsqueda solicitado por M4. |
| **Vehículo Activo** | Aquel vehículo del conductor marcado con `es_activo = True` con el cual opera en el turno actual. Un conductor puede registrar varios vehículos, pero operar solo uno a la vez. |
| **Vigencia Documental** | Condición temporal por la cual una licencia, VTV/RTO, habilitación municipal o póliza de seguro tiene estado `'aprobado'` y su `fecha_vencimiento` es estrictamente posterior a la fecha actual. |
| **Auditoría de Habilitación** | Registro histórico e inmutable que documenta quién, cuándo y por qué motivo cambió el estado de habilitación de un conductor. |

## 2. Modelo Táctico DDD: Entidades, Agregados y Value Objects

### 2.1 Fronteras del Agregado Raíz (`Conductor`)

El modelo sigue el patrón **Aggregate Root** alrededor de la entidad `Conductor` (`app/dominio/entidades.py`):

* **Raíz del Agregado (`Conductor`):** Protege las invariantes globales del perfil (coherencia entre `habilitado` y `estado_operativo`, unicidad del vehículo activo y consistencia del puntaje promedio).
* **Entidades Subordinadas:**
  * `LicenciaConducir`: Datos habilitantes del chofer (`numero_licencia`, `categoria`, `fecha_emision`, `fecha_vencimiento`, `estado_verificacion`).
  * `Vehiculo`: Unidad automotriz asociada al conductor (`patente`, `marca`, `modelo`, `anio`, `capacidad_pasajeros`, `es_activo`).
  * `DocumentoVehicular`: Certificados técnicos y legales del vehículo (`cedula_verde`, `vtv_rto`, `habilitacion_municipal`).
  * `PolizaSeguro`: Cobertura aseguradora vinculada a un vehículo (`aseguradora`, `numero_poliza`, `tipo_cobertura`, `fecha_inicio`, `fecha_vencimiento`).

### 2.2 Objetos de Valor Inmutables (`Value Objects`)

Implementados mediante `@dataclass(frozen=True)` en `app/dominio/objetos_valor.py`, validan su propia integridad en el constructor (`__post_init__`) haciendo imposible instanciar valores corruptos en memoria:

1. **`Coordenada`**:
   * Encapsula `latitud: float` y `longitud: float`.
   * Invariantes: $-90.0 \le \text{latitud} \le 90.0$ y $-180.0 \le \text{longitud} \le 180.0$ (rechazando valores `NaN` o infinitos).
2. **`Patente`**:
   * Normaliza automáticamente cadenas de entrada (`.strip().upper()`, eliminando espacios y guiones).
   * Valida formato argentino estándar (`AAA123`) y Mercosur (`AA123BB`).
3. **`RangoVigencia`**:
   * Encapsula `fecha_inicio: date` y `fecha_vencimiento: date`.
   * Invariante: `fecha_vencimiento > fecha_inicio`. Provee el método puro `esta_vigente(fecha_referencia: date) -> bool`.
4. **`PuntajeCalificacion`**:
   * Garantiza un valor entero acotado estrictamente al intervalo $[1, 5]$.

### 2.3 Diagrama UML de Clases del Dominio

> **Recurso visual:** `diagramas/m3-clases-dominio.png`

![Diagrama UML de Clases del Dominio — Módulo M3](diagramas/m3-clases-dominio.png)

*(Nota: El diagrama muestra las entidades, agregados, Value Objects inmutables y el servicio de dominio puro `EvaluadorElegibilidad` sin dependencias externas).*

## 3. Motor de Elegibilidad (`EvaluadorElegibilidad`)

### 3.1 Las 7 Reglas de Negocio de Habilitación

El servicio de dominio `EvaluadorElegibilidad` (`app/dominio/servicios_dominio.py`) evalúa de manera pura y determinista si un conductor reúne las condiciones exigidas para ser habilitado:

| # | Regla de Negocio | Condición Exigida | Motivo de Rechazo ante Incumplimiento |
| :--- | :--- | :--- | :--- |
| **R1** | **Existencia de Licencia** | El conductor debe tener registrada una `LicenciaConducir`. | `"El conductor no posee una licencia de conducir registrada."` |
| **R2** | **Licencia Aprobada y Vigente** | `licencia.estado_verificacion == 'aprobado'` y `licencia.fecha_vencimiento > fecha_actual`. | `"La licencia de conducir no está aprobada o se encuentra vencida."` |
| **R3** | **Vehículo Activo Asignado** | Debe existir exactamente un `Vehiculo` con `es_activo == True`. | `"El conductor no posee un vehículo activo asignado."` |
| **R4** | **Vehículo Aprobado y Antigüedad** | `vehiculo.estado_verificacion == 'aprobado'` y `vehiculo.anio >= ANIO_MINIMO_VEHICULO`. | `"El vehículo activo no está aprobado o supera la antigüedad máxima permitida."` |
| **R5** | **Documentación Vehicular Vigente** | Todos los documentos obligatorios (`cedula_verde`, `vtv_rto`) del vehículo activo deben estar en estado `'aprobado'` y no vencidos. | `"Documentación vehicular incompleta, pendiente o vencida."` |
| **R6** | **Póliza de Seguro Vigente** | El vehículo activo debe contar con al menos una `PolizaSeguro` aprobada con `fecha_inicio <= fecha_actual < fecha_vencimiento`. | `"El vehículo activo no cuenta con una póliza de seguro vigente."` |
| **R7** | **Umbral de Reputación Operativa** | `conductor.calificacion_promedio >= CALIFICACION_MINIMA_HABILITACION` (cuando `total_viajes_calificados >= MIN_VIAJES_EVALUACION`). | `"La calificación promedio del conductor está por debajo del umbral mínimo operativo."` |

### 3.2 Determinismo y Trazabilidad de Rechazos

`EvaluadorElegibilidad.evaluar(conductor, fecha_referencia)` retorna un objeto de resultado estructurado (`ResultadoElegibilidad`) que contiene:

* `es_elegible: bool`
* `motivos_incumplimiento: list[str]` (acumula **todas** las reglas incumplidas en una sola pasada, permitiendo al administrador y al conductor conocer todos los pendientes de una vez en lugar de descubrirlos uno por uno).

## 4. Máquinas de Estado y Ciclo de Vida Operativo

### 4.1 Estados Administrativos vs. Estados Operativos

M3 desacopla explícitamente dos dimensiones ortogonales del estado de un conductor:

1. **Dimensión Administrativa (`habilitado: bool`)**: Controlada exclusivamente por el rol `ADMIN` mediante evaluación documental.
2. **Dimensión Operativa (`estado_operativo: EstadoOperativo`)**: Controlada por el propio `CONDUCTOR` (al iniciar/finalizar turno) y por el módulo `M4 Despacho` (al asignar o finalizar un viaje):
   * `DESCONECTADO`: Fuera de línea; no recibe ofertas de viaje.
   * `DISPONIBLE`: En línea, geolocalizado y listo para recibir asignaciones de M4.
   * `EN_VIAJE`: Ejecutando un viaje activo asignado por M4.

**Invariante fundamental del agregado:**

$$
\text{habilitado} = \text{False} \implies \text{estado\_operativo} = \text{DESCONECTADO}
$$

Si un administrador inhabilita a un conductor que estaba `DISPONIBLE`, el dominio fuerza automáticamente su transición a `DESCONECTADO` y remueve su clave del índice geoespacial activo en Redis.

### 4.2 Matriz de Transiciones Válidas

| Estado Origen | Evento / Disparador | Actor Autorizado | Estado Destino | Condición de Guarda |
| :--- | :--- | :--- | :--- | :--- |
| `DESCONECTADO` | `conectarse()` | `CONDUCTOR` | `DISPONIBLE` | `conductor.habilitado == True` |
| `DISPONIBLE` | `desconectarse()` | `CONDUCTOR` / `ADMIN` | `DESCONECTADO` | Ninguna (siempre permitido). |
| `DISPONIBLE` | `asignar_viaje()` | `SISTEMA` (M4) | `EN_VIAJE` | `conductor.habilitado == True` |
| `EN_VIAJE` | `finalizar_viaje()` | `SISTEMA` (M4) | `DISPONIBLE` | Si sigue `habilitado == True` (sino pasa a `DESCONECTADO`). |
| `EN_VIAJE` | `cancelar_viaje()` | `SISTEMA` (M4) | `DISPONIBLE` | Si sigue `habilitado == True`. |
| *Cualquier estado* | `inhabilitar()` | `ADMIN` | `DESCONECTADO` (`habilitado=False`) | Registra auditoría obligatoria. |

### 4.3 Diagrama UML de Estados del Conductor

> **Recurso visual:** `docs/diagramas/m3-estados-conductor.png`

![Diagrama UML de Estados del Conductor — Módulo M3](diagramas/m3-estados-conductor.png)

*(Nota: El diagrama representa los estados compuestos del conductor, diferenciando la región administrativa `No Habilitado` vs. `Habilitado` y las transiciones internas `Desconectado`, `Disponible` y `En Viaje`).*

## 5. Reglas de Reputación y Cálculo Incremental de Calificaciones

Cuando el módulo **M6 (Calificaciones)** notifica una nueva calificación $p \in \{1, 2, 3, 4, 5\}$ asociada a un `viaje_id` no procesado previamente:

* Un conductor recién registrado inicia con `calificacion_promedio = 5.00` y `total_viajes_calificados = 0`.
* Ante la recepción de un nuevo puntaje $p_n$ (siendo $N$ el valor previo de `total_viajes_calificados` y $\bar{x}_N$ el promedio previo), el dominio actualiza el promedio en complejidad temporal $O(1)$ sin necesidad de escanear todo el historial:

$$
\bar{x}_{N+1} = \frac{(\bar{x}_N \cdot N) + p_n}{N + 1}
$$

* El resultado se redondea a 2 decimales (`ROUND_HALF_UP`) y se incrementa `total_viajes_calificados` a $N + 1$ dentro de la misma transacción que inserta el registro en `historial_calificaciones`.

## 6. Catálogo de Excepciones de Dominio

La capa `app/dominio/excepciones.py` define una jerarquía semántica independiente de códigos HTTP; la capa `app/api/` traduce cada excepción al código de estado REST correspondiente:

| Excepción de Dominio | Significado en el Negocio | Mapeo HTTP en `app/api` |
| :--- | :--- | :--- |
| `ErrorDominio` | Clase base para toda violación de reglas del negocio. | `400 Bad Request` |
| `RecursoNoEncontrado` | El `conductor_id`, `vehiculo_id` o `documento_id` no existe. | `404 Not Found` |
| `ReglaNegocioViolada` | Incumplimiento de alguna de las 7 reglas de `EvaluadorElegibilidad` o invariantes de Value Objects. | `422 Unprocessable Entity` |
| `ConflictoEstado` | Transición de estado inválida (ej. pasar a `disponible` estando inhabilitado) o duplicidad de clave única (DNI/patente). | `409 Conflict` |
| `AccesoDenegado` | Intento de operar sobre un recurso ajeno (`usuario_id != sub`). | `403 Forbidden` |