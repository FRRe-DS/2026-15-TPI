# Checklist de Calidad de la Especificación: Integraciones de M3 con M2, M4, M5 y M6

**Propósito**: Validar que la especificación esté completa y sea de calidad antes de pasar a las tareas
**Creada**: 2026-11-24 | **Reformada**: 2026-11-28 (contrato 3.0.0)
**Funcionalidad**: [spec.md](../spec.md)

## Calidad del Contenido

- [x] Sin detalles de implementación (lenguajes, frameworks). Las rutas y códigos de error citados son del contrato 3.0.0, que es el requisito.
- [x] Centrada en el valor para los módulos que integran y en lo que necesita el negocio
- [x] Todas las secciones obligatorias completas

## Completitud de los Requisitos

- [x] No quedan marcadores [NEEDS CLARIFICATION]
- [x] Los requisitos son comprobables y no ambiguos
- [x] Los criterios de éxito son medibles y no dependen de tecnologías
- [x] Todos los escenarios de aceptación están definidos
- [x] Los casos borde están identificados
- [x] El alcance está acotado (qué hace Backend y qué los otros grupos)
- [x] Dependencias y supuestos identificados

## Preparación de la Funcionalidad

- [x] Todos los requisitos funcionales tienen criterios de aceptación claros
- [x] Los escenarios cubren los flujos principales (lote de ofertas, listado, `OCUPADO`, calificación del conductor y del cliente, rol de servicio)
- [x] No se filtran detalles de implementación en la especificación

## Notas

- Lo que depende de otros grupos queda como dependencia explícita: filas existentes y token (Datos y seguridad), quién llama a `responder` en M5, contrato de M2 y ajuste del frontend.
- Decisiones reflejadas: M3 no llama a nadie; M4 consulta por `GET`; la app llama a M5 y M6 directo y después informa el estado; las ofertas llegan en lote con el formato de M5; la calificación al conductor la manda M2 y no se valida contra una oferta.
