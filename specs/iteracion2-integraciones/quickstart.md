# Guía de validación (Fase 1): Integraciones de M3 con M4, M5 y M6

Cómo comprobar que el flujo funciona de punta a punta. Detalle de operaciones: [contracts/operaciones.md](./contracts/operaciones.md); datos: [data-model.md](./data-model.md).

## Requisitos previos

- Backend con la migración de Datos y seguridad aplicada ([#123](https://github.com/FRRe-DS/2026-15-TPI/issues/123)).
- Stack levantado: `docker compose up --build -d` (API en `8080`, Keycloak en `8081`).
- Tokens de cada rol (`operador`, `conductor`, `servicio`) como en [DESPLIEGUE.md](../../DESPLIEGUE.md).
- Un conductor habilitado (`APROBADA`), con vehículo activo `APROBADA`, en estado `DISPONIBLE`. El seed trae uno.
- M6 simulado (en las pruebas, un servidor local o `MockTransport`) con `M6_URL` apuntando a él, solo desde la PR 5. Antes, o sin URL, las acciones del viaje responden `502` y el resto sigue funcionando.

## Pruebas automáticas

```powershell
cd backend
uv run ruff check . ; uv run ruff format --check .
uv run pytest tests/unitarios tests/api
```

Las de integración y contrato corren solo en el CI (no hay Docker local).

## Escenarios manuales

1. **Oferta (historia 1).** Con token `servicio`: `POST /api/v1/conductores/{id}/solicitudes` con el cuerpo del contrato. Esperado: `201` y la oferta `PENDIENTE`. Repetir el pedido idéntico: `201` con la misma oferta. Cambiar `tipo_servicio` con el mismo `id_viaje`: `409 SOLICITUD_DUPLICADA`. Con token `conductor`: `403`.
2. **Listado.** Con token del conductor: `GET /conductores/{id}/solicitudes?estado=PENDIENTE` devuelve la oferta con `id_viaje`, `id_solicitud_m5`, `tipo_servicio`, `origen` y `destino`.
3. **Aceptar o rechazar (historia 2).** `POST /api/v1/solicitudes/{id_solicitud}` responde `404`: la operación ya no está en M3 y el contrato 2.1.0 no la tiene.
4. **Calificar (historia 3).** Con token `servicio`: `POST /conductores/{id}/calificaciones` con el `id_viaje` de la oferta `ACEPTADO` y `puntaje` 5. Esperado: `201`; `GET /conductores/{id}` muestra `cantidad_calificaciones` y `puntaje_promedio` actualizados. Mismo pedido: `201` sin sumar. Otro puntaje: `409`. Viaje desconocido: `404`.
5. **Solo lectura de M4 (historia 4).** Con token `servicio`: las lecturas responden `200`; `PATCH .../estado` responde `403`.
6. **Viaje en curso (historia 5, con el adaptador de la PR 5).** Con el conductor `OCUPADO` y M6 simulado en `200`: `POST .../viaje/finalizacion` deja al conductor `DISPONIBLE`. Con M6 caído: `502` y el estado no cambia.

## Resultado esperado

Las tres historias de entrada pasan con los códigos indicados y ninguna falla de M6 deja un estado a medias.
