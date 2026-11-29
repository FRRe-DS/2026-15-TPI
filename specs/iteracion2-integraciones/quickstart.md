# Guía de validación (Fase 1): Integraciones de M3 con M2, M4, M5 y M6

Cómo comprobar que el flujo funciona de punta a punta. Detalle de operaciones: [contracts/operaciones.md](./contracts/operaciones.md); datos: [data-model.md](./data-model.md).

## Requisitos previos

- Backend con la migración de Datos y seguridad aplicada ([#125](https://github.com/FRRe-DS/2026-15-TPI/issues/125)).
- Stack levantado: `docker compose up --build -d` (API en `8080`, Keycloak en `8081`).
- Tokens de cada rol (`operador`, `conductor`, `servicio`) como en [DESPLIEGUE.md](../../DESPLIEGUE.md).
- Un conductor habilitado (`APROBADA`), con vehículo activo `APROBADA`, en estado `DISPONIBLE`. El seed trae uno.

## Pruebas automáticas

```powershell
cd backend
uv run --group dev ruff check . ; uv run --group dev ruff format --check .
uv run pytest tests/unitarios tests/api
```

Las de integración y contrato corren solo en el CI (no hay Docker local).

## Escenarios manuales

1. **Lote de ofertas (historia 1).** Con token `servicio`: `POST /api/v1/solicitudes/ofertas/lotes` con el cuerpo del contrato. Esperado: `200` con `ofertas_recibidas`. Repetir el mismo lote: `200` sin duplicar. Mismo `oferta_id` con otro `tipo_vehiculo`: `409 SOLICITUD_DUPLICADA`. Un conductor inexistente en el lote: `404` y ninguna oferta guardada. Con token `conductor`: `403`.
2. **Listado (historia 2).** Con token del conductor: `GET /conductores/{id}/solicitudes?estado=PENDIENTE` devuelve la oferta con `oferta_id`, `solicitud_id`, `tipo_vehiculo` y coordenadas. `POST /api/v1/solicitudes/{id}` responde `404`.
3. **`OCUPADO` (historia 3).** Con el conductor `DISPONIBLE`: `PATCH .../estado` con `{"estado": "OCUPADO"}` responde `200`; repetirlo, `200`; estando `CONECTADO`, `409 TRANSICION_INVALIDA`.
4. **Calificar al conductor (historia 4).** Con token `servicio`: `POST /conductores/{id}/calificaciones` con `id_viaje` y `puntaje` 5. Esperado: `201`; `GET /conductores/{id}` muestra `cantidad_calificaciones` y `puntaje_promedio` actualizados. Mismo pedido: `201` sin sumar. Otro puntaje: `409`.
5. **Calificar al cliente (historia 5).** Con token del conductor: `POST /conductores/{id}/calificaciones-cliente` con `id_viaje`, `id_cliente`, `puntaje_cli` y `comentario_cli`: `201`. Repetir: `201`; con otro comentario: `409`. Con token `servicio`: `403`.
6. **Solo lectura de M4 (historia 6).** Con token `servicio`: las lecturas responden `200`; `PATCH .../estado` responde `403`.

## Resultado esperado

Las seis historias pasan con los códigos indicados y un lote que falla no deja ofertas a medias.
