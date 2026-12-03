# Integración M2 → M3: calificaciones

**Contrato vigente:** [`docs/contract/openapi.yaml`](../contract/openapi.yaml) 3.0.1, operación `calificarConductor`.
**Estado:** implementado en M3 (PRs #128/#129). Este documento es la guía operativa para M2.

## Endpoint

```http
POST /api/v1/conductores/{id_conductor}/calificaciones
Authorization: Bearer <JWT del realm m3 con rol servicio>
Content-Type: application/json

{
  "id_viaje": "7b0e3a8e-4f7c-4d1a-9a52-1f0c2f9d6b11",
  "puntaje": 5
}
```

Respuesta `201`:

```json
{
  "id": "b7f91658-e680-5b4b-88bc-0218000f7a75",
  "id_viaje": "7b0e3a8e-4f7c-4d1a-9a52-1f0c2f9d6b11",
  "id_conductor": "a1f3c5d7-2b4e-4f60-8a91-3c5e7d9f0001",
  "puntaje": 5,
  "fecha": "2026-11-20T22:10:00Z"
}
```

## Identificadores

| Campo | Origen | Regla |
|---|---|---|
| `id_conductor` | M3 (UUID) | El mismo que M5 usa como `driverId` y que M6 usa en el viaje. Debe existir en M3. |
| `id_viaje` | M6 (UUID) | Estable por viaje. Es la clave de idempotencia. M3 no verifica que el viaje exista. |
| `puntaje` | M2 | Entero de 1 a 5. |

M2 **no** envía `id_cliente` en este endpoint. Si necesita asociar la calificación a su cliente, lo guarda de su lado con el `id_viaje`.

## Idempotencia

- Mismo `id_viaje` + mismo `puntaje` → `201` con la calificación existente, sin duplicar ni volver a sumar.
- Mismo `id_viaje` + otro `puntaje` → `409 CALIFICACION_DUPLICADA`; no se sobrescribe.
- M2 debe reintentar siempre con el mismo `id_viaje`.

## Errores

| HTTP | Código | Acción de M2 |
|---|---|---|
| `400` | `SOLICITUD_INVALIDA` | Bug de formato; no reintentar. |
| `401` | `NO_AUTENTICADO` | Renovar el token de servicio; reintentar una vez. |
| `403` | `SIN_PERMISOS` | El token no tiene rol `servicio`; corregir la configuración. |
| `404` | `NO_ENCONTRADO` | El conductor no existe en M3; inconsistencia de datos. |
| `409` | `CALIFICACION_DUPLICADA` | Ya hay una calificación con otro puntaje; no sobrescribir. |
| `422` | `DATOS_INVALIDOS` | Puntaje fuera de 1..5; bug de M2. |
| `429` | `LIMITE_DE_SOLICITUDES` | Respetar `Retry-After` y reintentar con backoff. |
| `500` | `ERROR_INTERNO` | Reintentar con backoff; alertar si persiste. |
| `503` | `SERVICIO_TEMPORALMENTE_NO_DISPONIBLE` | Reintentar con backoff. |
| timeout | — | Reintentar con el mismo `id_viaje` (idempotente). |

## Token

- M3 acepta el rol **`servicio`** en este endpoint.
- Para una prueba rápida sirve la cuenta técnica existente (`servicio.m4`, variables `M3_SERVICIO_USERNAME` / `M3_SERVICIO_PASSWORD`).
- Para producción se recomienda un cliente propio de M2 (`m2-api`) con *service account* y el rol `servicio`. Queda pendiente de acuerdo con Datos y seguridad (issue #131).
- **No** usar el token del cliente final: M3 no tiene un rol `cliente`.

## Ejemplo con `curl`

```bash
TOKEN=$(curl -s -X POST "http://localhost:8081/realms/m3/protocol/openid-connect/token" \
  -d "grant_type=password" \
  -d "client_id=m3-api" \
  -d "client_secret=$KEYCLOAK_M3_CLIENT_SECRET" \
  -d "username=$M3_SERVICIO_USERNAME" \
  -d "password=$M3_SERVICIO_PASSWORD" | jq -r .access_token)

curl -s -X POST \
  "http://localhost:8080/api/v1/conductores/a1f3c5d7-2b4e-4f60-8a91-3c5e7d9f0001/calificaciones" \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"id_viaje":"7b0e3a8e-4f7c-4d1a-9a52-1f0c2f9d6b11","puntaje":5}'
```

Después de una calificación nueva, `GET /api/v1/conductores/{id}` muestra `cantidad_calificaciones` incrementado y `puntaje_promedio` actualizado. Un reenvío idéntico no los cambia.
