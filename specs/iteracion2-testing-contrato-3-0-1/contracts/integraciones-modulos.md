# Contratos de integración verificados: M5 y M2

Fronteras de M3 que tocan las pruebas de esta funcionalidad. No se prueban los módulos vecinos desplegados: se representan con tokens y payloads acordes al contrato.

## M5 — Solicitud y Despacho

**Dirección**: M5 → M3.

**Operación**: `POST /solicitudes/ofertas/lotes` (`recibirOfertas`), rol `servicio`.

**Cuerpo**:

```json
{
  "ofertas": [
    {
      "oferta_id": "7b0e3a8e-4f7c-4d1a-9a52-1f0c2f9d6b11",
      "solicitud_id": "0f0b7c1e-3a5d-4c2b-8e9f-1a2b3c4d5e6f",
      "id_conductor": "a1f3c5d7-2b4e-4f60-8a91-3c5e7d9f0001",
      "tipo_vehiculo": "AUTO",
      "origen": { "latitud": -31.6107, "longitud": -60.6973 },
      "destino": { "latitud": -31.7333, "longitud": -60.5297 },
      "vence_en": "2026-11-29T18:45:30Z"
    }
  ]
}
```

**Respuesta `200`**:

```json
{ "ofertas_recibidas": 1 }
```

**Reglas verificadas**:

- Lote de 1 a 50 ofertas; `oferta_id` e `id_conductor` no se repiten dentro del lote.
- Idempotencia por `oferta_id`: reenvío idéntico no duplica y conserva `vence_en`.
- Mismo `oferta_id` con otros datos → `409 SOLICITUD_DUPLICADA`.
- Lote nuevo con `vence_en` pasado → `422 DATOS_INVALIDOS`.
- Conductor inexistente → `404`; el lote no se persiste parcialmente.
- M3 no registra aceptación ni rechazo: eso ocurre en M5.

**Consulta de M3**: `GET /conductores/{id_conductor}/solicitudes` (rol conductor propio u operador). Devuelve las ofertas con `estado` efectivo `PENDIENTE` o `VENCIDA`.

**Consumidor de M3**: M4 lee conductores, vehículos, estado y ubicación; no escribe.

## M2 — Calificaciones

**Dirección**: M2 → M3.

**Operación**: `POST /conductores/{id_conductor}/calificaciones` (`calificarConductor`), rol `servicio`.

**Cuerpo**:

```json
{ "id_viaje": "7b0e3a8e-4f7c-4d1a-9a52-1f0c2f9d6b11", "puntaje": 5 }
```

**Respuesta `201`**:

```json
{
  "id": "b7f91658-e680-5b4b-88bc-0218000f7a75",
  "id_viaje": "7b0e3a8e-4f7c-4d1a-9a52-1f0c2f9d6b11",
  "id_conductor": "a1f3c5d7-2b4e-4f60-8a91-3c5e7d9f0001",
  "puntaje": 5,
  "fecha": "2026-11-20T22:10:00Z"
}
```

**Reglas verificadas**:

- Idempotencia por `id_viaje`; reenvío idéntico `201`, distinto puntaje `409 CALIFICACION_DUPLICADA`.
- `puntaje` en 1–5; fuera de rango `422`.
- Actualiza `suma_puntajes` y `cantidad_calificaciones` una sola vez.
- `puntaje_promedio` derivado, dos decimales, `null` sin calificaciones.

## App del conductor — calificación al cliente

**Dirección**: app → M3.

**Operación**: `POST /conductores/{id_conductor}/calificaciones-cliente` (`calificarCliente`), conductor propio u operador.

**Cuerpo**:

```json
{
  "id_viaje": "7b0e3a8e-4f7c-4d1a-9a52-1f0c2f9d6b11",
  "id_cliente": "5c2d1e0f-9a8b-4c7d-8e6f-0a1b2c3d4e5f",
  "puntaje_cli": 4,
  "comentario_cli": "Llegó puntual"
}
```

**Reglas verificadas**:

- Única por `(id_conductor, id_viaje)`; reenvío idéntico `201`, distinto `409`.
- `comentario_cli` opcional, hasta 500 caracteres.
- Conductor ajeno `403 ACCESO_PROHIBIDO`; `servicio` `403 SIN_PERMISOS`.
- No modifica el promedio del conductor.

## M6 — Viajes

M6 no escribe en M3. La app informa el resultado con `PATCH /conductores/{id_conductor}/estado`:

- `OCUPADO` al aceptar una oferta en M5 (solo desde `DISPONIBLE`).
- `DISPONIBLE` al finalizar o cancelar el viaje.

M3 no verifica con M5 ni con M6 que la transición haya ocurrido.

## M1 — Identidad

- Emite tokens con `realm_access.roles` que incluyen `operador`, `conductor` y/o `servicio`.
- El token de conductor trae `id_conductor` como texto UUID.
- El token de operador trae `id_operador` como texto UUID.
- El token de `servicio` no necesita claim adicional.
- La API decide el acceso por el token, nunca por el id del cuerpo o la ruta.

## Resumen de roles vigente (3.0.1)

| Rol | Puede | No puede |
|---|---|---|
| `operador` | leer y escribir habilitación, documentación, vehículos, estado y calificaciones al cliente; listar conductores | `POST /solicitudes/ofertas/lotes`, `POST .../calificaciones` |
| `conductor` | operar sobre su propio `id_conductor`: estado, documentación, vehículos, calificación al cliente; alta inicial | listar conductores; operar sobre otro conductor; lotes; calificar al conductor |
| `servicio` | leer conductores, vehículos, estado y ubicación; `POST /solicitudes/ofertas/lotes`; `POST .../calificaciones` | escrituras de operador, `PATCH /estado`, `calificaciones-cliente` |

Cualquier acceso no permitido responde `403 SIN_PERMISOS`; un conductor sobre otro conductor responde `403 ACCESO_PROHIBIDO` y se evalúa antes de buscar el recurso (un id inexistente da `403`, no `404`).
