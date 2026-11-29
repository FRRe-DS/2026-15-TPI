# Investigación: Cierre de la verificación del contrato 3.0.1

## Decisiones

### 1. No se agregan pruebas unitarias de backend

**Decisión**: la acción de "tests unitarios de backend de lo agregado en las PRs" se evalúa y se descarta.

**Evidencia**:

| Pieza | Cobertura existente |
|---|---|
| Calificación al conductor | `backend/tests/unitarios/aplicacion/test_calificar_conductor.py` (7 pruebas: totales, reenvío, conflicto, otro conductor, rango) |
| Calificación al cliente | `backend/tests/unitarios/aplicacion/test_calificar_cliente.py` (10 pruebas: comentario, unicidad, bloqueo) |
| Dominio de calificación | `backend/tests/unitarios/dominio/test_calificacion.py` (puntaje, comentario, comparación) |
| Ofertas de M5 | `backend/tests/unitarios/aplicacion/test_recibir_ofertas.py` (16 pruebas: lote, duplicados, vencimiento, carrera, rollback) |
| `OCUPADO` | `backend/tests/unitarios/dominio/test_disponibilidad.py` y `test_actualizar_estado_conductor.py` (transiciones, idempotencia, vehículo activo, ubicación) |

Agregar pruebas equivalentes duplicaría cobertura sin aumentar la confianza. Lo que falta está en las capas de integración, contrato, concurrencia y E2E.

### 2. El test de contrato debe comparar el conjunto exacto, no solo la presencia

**Decisión**: comparar `set(paths × métodos)` contra las 19 operaciones canónicas.

**Motivo**: hoy `test_openapi_ejemplos.py` verifica que las 19 esperadas existan, pero no que no haya otras. Una ruta retirada que quede en el YAML pasaría inadvertida. La #132 demostró que mover una ruta puede dejar restos; la comprobación exacta convierte ese riesgo en un fallo de CI.

**Alternativa descartada**: validar solo con `openapi-core`. Valida forma, no alcance.

### 3. Integración HTTP→PostgreSQL en lugar de más tests de repositorio

**Decisión**: probar el recorrido completo (router → caso de uso → unidad de trabajo → SQL) contra la base real.

**Motivo**: `test_sql_solicitudes.py` y `test_sql_calificaciones.py` prueban el repositorio aislado. No demuestran que el caso de uso confirme la transacción, que el rollback deje la base limpia ni que la respuesta HTTP coincida con el contrato. La #128 y la #132 agregaron persistencia nueva; ese es el hueco.

**Alternativa descartada**: duplicar pruebas de repositorio con más combinaciones. No cubre la coordinación entre capas.

### 4. Concurrencia con barrera, sin `sleep`

**Decisión**: dos clientes HTTP independientes coordinados por una barrera de inicio; aserciones exactas sobre filas y totales.

**Motivo**: el repositorio ya usa ese patrón en `tests/integracion/concurrencia/` para DNI, patente y habilitación. Es determinista y repetible. `sleep` induce carreras inestables y hace fallar CI de forma intermitente.

**Alcance**: lotes idénticos, calificaciones del mismo viaje y `PATCH /estado` contra una calificación.

### 5. E2E con tokens reales, no firmados

**Decisión**: obtener tokens por password grant del realm `m3` en el Compose.

**Motivo**: los tests de API firman tokens localmente; no demuestran que Keycloak emita los roles ni el claim `id_conductor` que la API espera. La matriz de roles del contrato incluye `servicio`, que hasta ahora solo se probaba con dobles.

**Alternativa descartada**: firmar tokens en el E2E. Repetiría el test de API y no probaría la integración con identidad.

### 6. El ajuste del frontend se reporta, no se implementa acá

**Decisión**: Testing no agrega ni modifica pruebas de `frontend/`. El defecto detectado (la app sigue invocando `POST /solicitudes/{id_solicitud}`) se entrega al grupo Frontend como dependencia.

**Motivo**: la app es responsabilidad del grupo Frontend, igual que las reglas de negocio son de Backend. Testing cubre la API que la app consumirá (`PATCH /estado` con `OCUPADO`) en integración y E2E.

**Recomendación para Frontend**: agregar una prueba que compare las rutas de `src/lib/api.ts` con `docs/contract/openapi.yaml`; así una ruta retirada no vuelve a pasar inadvertida.

### 7. Sin jobs nuevos de CI

**Decisión**: usar `contrato`, `test` y `entorno`.

**Motivo**: un job nuevo puede quedar verde por omisión si no es requerido. Los jobs existentes ya tienen la infraestructura (uv, PostgreSQL, Compose) y el check requerido `ci` los agrega.

### 8. IDs del seed como fuente

**Decisión**: leer constantes del seed (`infra/seed/cargar_datos.py`) o crear datos propios con UUID únicos por prueba.

**Motivo**: los UUID del seed ya existen y están referenciados por el E2E (`a1f3c5d7-…-0001`). Hardcodear UUID sueltos duplica la fuente de verdad y se rompe si el seed cambia.

## Riesgos de ejecución

| Riesgo | Impacto | Mitigación |
|---|---|---|
| Docker no disponible en local | Las acciones 2–4 no corren locales | CI las ejecuta; el registro local se completa cuando Docker esté arriba |
| Rate limiting en E2E | `429` inesperado | Usar tokens autenticados (límite 1000) y no ráfagas anónimas |
| Seed cambiante | Pruebas frágiles | Leer constantes del seed y crear datos propios |
| Tests de concurrencia inestables | CI intermitente | Barrera de inicio, sin `sleep`, aserciones por conjunto |
| Frontend desalineado con la ruta retirada | Flujo real roto en la app | Reportado al grupo Frontend como dependencia; la API que usará queda cubierta por integración y E2E |
| Contrato y app desincronizados | Falla el job `contrato` | Test de versión y de conjunto exacto |

## Contratos vecinos: estado vigente

- **M5**: envía el lote con `POST /solicitudes/ofertas/lotes`, rol `servicio`; M3 no guarda aceptación ni rechazo.
- **M2**: registra la calificación con `POST /conductores/{id}/calificaciones`, rol `servicio`.
- **M4**: solo lectura de conductores, vehículos, estado y ubicación.
- **M1**: emite tokens con rol `servicio` y claim `id_conductor` cuando corresponde.
- **M6**: no escribe en M3; la app informa `OCUPADO`/`DISPONIBLE` con `PATCH /estado`.

No hay clientes HTTP salientes de M3 hacia estos módulos en esta iteración.
