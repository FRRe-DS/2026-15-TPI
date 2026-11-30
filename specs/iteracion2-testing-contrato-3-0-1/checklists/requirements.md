# Checklist de Calidad de la Especificación: Cierre de la verificación del contrato 3.0.1

## Calidad del Contenido

- [x] La especificación describe el problema y el resultado esperado sin ambigüedad: cerrar la verificación de lo integrado por las PRs #128, #129, #132 y #133.
- [x] Las cinco historias tienen prioridad, justificación, prueba independiente y escenarios de aceptación.
- [x] Los escenarios usan el formato Dado/Cuando/Entonces.
- [x] Los casos límite cubren contrato, idempotencia, atomicidad, concurrencia, roles y datos del seed.
- [x] Los requisitos funcionales son numerados y verificables (FR-101 a FR-120).
- [x] Los criterios de éxito son medibles (SC-101 a SC-112).
- [x] No se inventan reglas de negocio ni esquemas nuevos.
- [x] El alcance productivo se limita a los ejemplos y al catálogo de errores del contrato.

## Completitud de Requisitos

- [x] El contrato se verifica por conjunto exacto, no solo por presencia.
- [x] La versión `3.0.1` se verifica en el YAML y en la aplicación.
- [x] Las rutas retiradas se verifican con `404`.
- [x] El catálogo de errores incluye `ACCESO_PROHIBIDO` y los códigos de 3.0.1.
- [x] Las tres operaciones nuevas tienen cobertura de contrato, integración y E2E.
- [x] La calificación al cliente tiene cobertura propia.
- [x] La concurrencia cubre ofertas, calificaciones y estado.
- [x] El defecto del frontend (ruta retirada) queda reportado al grupo Frontend como dependencia, fuera de esta suite.
- [x] Las pruebas se ejecutan en jobs existentes, sin jobs paralelos.
- [x] No se agregan pruebas unitarias de backend porque ya existen y se documenta la evidencia.

## Preparación de la Funcionalidad

- [x] Las tareas están agrupadas en cuatro acciones con un máximo de cinco tareas cada una.
- [x] Cada tarea indica archivo, comportamiento y nivel de prueba.
- [x] Las tareas Red se confirman fallando antes del Green.
- [x] El orden de ejecución respeta dependencias (contrato → integración → concurrencia → E2E).
- [x] La definición de terminado exige CI verde sin tests omitidos.
- [x] Los IDs T901–T914 no chocan con otras iteraciones.
- [x] Los comandos de `quickstart.md` son ejecutables en local y en CI.
- [x] El modelo de datos distingue tablas existentes de datos de prueba y no propone migraciones.

## Notas

- El ajuste del frontend (dejar de responder ofertas en M3 y enviar `OCUPADO` después de la aceptación en M5) es del grupo Frontend. Testing lo reporta y no lo implementa ni lo prueba.
- `specs/iteracion2-backend/contracts/token-jwt.md` quedó desactualizado (lista `POST /solicitudes/{id_solicitud}` y describe al `servicio` como solo lectura). Es de Backend; se reporta, no se modifica acá.
- Las PRs #129 y #133 ya cubren parte de las pruebas de `OCUPADO` y la documentación de integraciones. Esta funcionalidad no las repite: se concentra en los huecos verificados.
- Si al ejecutar una prueba aparece un defecto de Backend, se documenta con su test Red y se corrige en Backend; no se cambia el test para ocultarlo.
