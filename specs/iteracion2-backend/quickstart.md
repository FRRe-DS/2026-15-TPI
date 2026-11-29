# Guía de Validación: Iteración 2 — Backend

Cómo comprobar que los endpoints nuevos funcionan, con un token de cada rol. Los comandos se vuelven ciertos a medida que se integran las PRs de [plan.md](./plan.md). El arranque del entorno (Compose, Keycloak, migraciones) es el de la [Iteración 1](../iteracion1/quickstart.md).

## Requisitos previos

- Los de la Iteración 1: Docker con Compose, Python 3.12 y [uv](https://docs.astral.sh/uv/).
- Para probar contra el entorno real: la migración, el seed, el rol `servicio` y el claim `id_conductor` del grupo de Datos y seguridad (ver [data-model.md](./data-model.md) y [contracts/token-jwt.md](./contracts/token-jwt.md)).

## 1. Pruebas automáticas (no necesitan Keycloak)

```bash
cd backend
uv sync --frozen --all-groups
uv run ruff check . && uv run ruff format --check .
uv run pytest tests/unitarios tests/api --cov --cov-fail-under=65
```

Resultado esperado: todo en verde. Los tests de API firman sus propios tokens con los tres roles; no hay que levantar nada.

Los repositorios SQL se prueban contra PostgreSQL real (requiere Docker en marcha):

```bash
uv run pytest tests/integracion/repositorios
```

## 2. Obtener un token de cada rol (entorno real)

Como en la Iteración 1, con las credenciales de `.env` en la raíz:

```bash
curl -s -X POST "http://localhost:8081/realms/m3/protocol/openid-connect/token" \
  -d "grant_type=password" -d "client_id=$CLIENTE" -d "client_secret=$SECRETO" \
  -d "username=$USUARIO" -d "password=$CLAVE"
```

| Rol | Cómo obtenerlo | Qué trae el token |
|---|---|---|
| operador | usuario operador de prueba | `id_operador` |
| conductor | usuario conductor de prueba | `id_conductor`, igual al de un conductor del seed |
| servicio | cuenta técnica de M4 | solo el rol |

Guardar cada token en `TOKEN_OPERADOR`, `TOKEN_CONDUCTOR` y `TOKEN_SERVICIO`. En lo que sigue, `ID` es el conductor del usuario conductor de prueba y `OTRO` es el de otro conductor del seed.

## 3. Estado y ubicación

```bash
# El conductor consulta y actualiza lo suyo
curl -s -H "Authorization: Bearer $TOKEN_CONDUCTOR" http://localhost:8080/api/v1/conductores/$ID/estado
curl -s -X PATCH -H "Authorization: Bearer $TOKEN_CONDUCTOR" -H "Content-Type: application/json" \
  -d '{"estado": "DISPONIBLE"}' http://localhost:8080/api/v1/conductores/$ID/estado
curl -s -H "Authorization: Bearer $TOKEN_SERVICIO" http://localhost:8080/api/v1/conductores/$ID/ubicacion
```

Resultado esperado:
- El estado devuelve `estado`, `id_vehiculo_activo` y `actualizado`, sin coordenadas.
- El `PATCH` deja `DISPONIBLE` solo si el conductor está `APROBADA` y su vehículo activo también; si no, `422` `CONDUCTOR_NO_HABILITADO`. Pedir `DISPONIBLE` estando `DESCONECTADO` lo conecta.
- Pedir `{"estado": "OCUPADO"}` desde `DISPONIBLE` deja al conductor ocupado; desde otro estado da `422 CONDUCTOR_NO_HABILITADO`. La app lo pide después de aceptar una oferta en M5.
- Un conductor sin ubicación que pasa de `DESCONECTADO` a otro estado recibe la ubicación simulada fija (`-27.4511, -58.9867` por defecto).
- Con el token de servicio, `PATCH .../estado` da `403`.

## 4. Un conductor no ve lo de otro

```bash
curl -s -o /dev/null -w "%{http_code}\n" -H "Authorization: Bearer $TOKEN_CONDUCTOR" \
  http://localhost:8080/api/v1/conductores/$OTRO/estado
curl -s -o /dev/null -w "%{http_code}\n" -H "Authorization: Bearer $TOKEN_CONDUCTOR" \
  http://localhost:8080/api/v1/conductores
```

Resultado esperado: `403` en ambos (`ACCESO_PROHIBIDO` el primero y `SIN_PERMISOS` el segundo). Con `TOKEN_OPERADOR` y con `TOKEN_SERVICIO`, ambos responden `200`.

## 5. Solicitudes y calificaciones

```bash
curl -s -H "Authorization: Bearer $TOKEN_CONDUCTOR" "http://localhost:8080/api/v1/conductores/$ID/solicitudes?estado=PENDIENTE"
curl -s -X POST -H "Authorization: Bearer $TOKEN_SERVICIO" -H "Content-Type: application/json" \
  -d '{"solicitud_id":"1d4ed086-70cd-4ef8-a970-20270d7eab8a","origen_latitud":-27.451,"origen_longitud":-58.986,"destino_latitud":-27.465,"destino_longitud":-58.975,"tipo_vehiculo":"AUTO","ofertas":[{"oferta_id":"3a994ed3-1cd9-4095-9c29-f846a72fb303","conductor_id":"'$ID'"}],"vence_en":"2026-11-30T23:59:30Z"}' \
  http://localhost:8080/api/v1/solicitudes/ofertas/lotes
curl -s -X POST -H "Authorization: Bearer $TOKEN_SERVICIO" -H "Content-Type: application/json" \
  -d '{"id_viaje":"7b0e3a8e-4f7c-4d1a-9a52-1f0c2f9d6b11","puntaje":5}' \
  http://localhost:8080/api/v1/conductores/$ID/calificaciones
curl -s -X POST -H "Authorization: Bearer $TOKEN_CONDUCTOR" -H "Content-Type: application/json" \
  -d '{"id_viaje":"7b0e3a8e-4f7c-4d1a-9a52-1f0c2f9d6b11","id_cliente":"3f1b2c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d","puntaje_cli":4,"comentario_cli":"Puntual y amable."}' \
  http://localhost:8080/api/v1/conductores/$ID/calificaciones-cliente
```

Resultado esperado:
- La lista trae solo las ofertas del conductor; una `PENDIENTE` ya vencida figura como `VENCIDA`.
- `POST /solicitudes/ofertas/lotes` devuelve `200` con `ofertas_recibidas`; el reenvío idéntico no duplica y unos datos distintos con el mismo `oferta_id` dan `409 SOLICITUD_DUPLICADA`.
- Las calificaciones devuelven `201`; un reenvío idéntico devuelve la existente y un cambio de puntaje o comentario da `409 CALIFICACION_DUPLICADA`.
- `POST /solicitudes/ofertas/lotes` y `POST .../calificaciones` exigen el rol `servicio` (M5 y M2); `.../calificaciones-cliente` la hace el propio conductor o un operador.
- Después de aceptar en M5, la app del conductor llama a `PATCH .../estado` con `OCUPADO`. Para volver a `DISPONIBLE`, lo pide con `PATCH .../estado`.

Las ofertas y calificaciones de prueba las carga el seed; M5 y M2 las envían en producción.

## 6. Vehículo

```bash
curl -s -H "Authorization: Bearer $TOKEN_CONDUCTOR" http://localhost:8080/api/v1/conductores/$ID/vehiculos/$ID_VEHICULO/tipos-servicio
curl -s -X POST -H "Authorization: Bearer $TOKEN_CONDUCTOR" -H "Content-Type: application/json" \
  -d '{"tipo": "SEGURO", "numero": "S-123", "fecha_emision": "2026-01-01", "fecha_vencimiento": "2027-01-01", "url_archivo": "https://ejemplo.test/seguro.pdf"}' \
  http://localhost:8080/api/v1/conductores/$ID/vehiculos/$ID_VEHICULO/documentacion
```

Resultado esperado:
- Los tipos de servicio salen con su `habilitado`: verdadero si el vehículo está aprobado.
- El documento se crea con `201` y estado `VIGENTE`; con vencimiento anterior a la emisión, `422`.
- `GET .../vehiculos/$ID_VEHICULO` incluye el documento en `documentos`.

## 7. Paridad con el contrato

```bash
cd backend
uv run pytest tests/api/test_paridad_rutas.py tests/contrato -q
```

Resultado esperado: la API genera las 19 operaciones del contrato 3.0.0 con sus `operationId`.

## Advertencias

- M4 y M6 no escriben en M3: el contrato 3.0.0 no tiene operaciones de integración. M5 envía ofertas y M2 registra calificaciones; `OCUPADO` se informa desde `DISPONIBLE` con `PATCH /conductores/{id}/estado`.
- Los cambios de estado de un mismo conductor se serializan: un cambio de estado y un alta de calificación simultáneos se aplican uno tras otro, sin perder ninguno.

## Recorrido contra el entorno real (2026-11-08)

Se levantó Compose desde `dev` (con L9, L10, las migraciones 0002 y 0003 y el seed) y se recorrieron las secciones 3 a 6 con los tokens de operador y de conductor (`conductor.m3`, `id_conductor` UUID `f63081d8-0a92-5d4b-b95c-24478eef301c`). Todo respondió como dice esta guía, con estas diferencias:

- **No se pudo comprobar con el rol `servicio` en vivo.** El `.env` local es anterior a la cuenta técnica de M4 y no tiene `M3_SERVICIO_USERNAME` ni `M3_SERVICIO_PASSWORD`; hay que sumarlos desde `.env.example` y recrear Keycloak (el realm solo se importa con el volumen vacío). Los permisos del servicio quedan cubiertos por las pruebas de integración (`test_lectura_m4`) y de API.
- El seed trae 7 conductores, 5 vehículos, 3 documentos de vehículo, 5 ofertas (`PENDIENTE`/`VENCIDA`), 7 calificaciones y 3 calificaciones-cliente, todas con IDs UUID. El conductor de prueba solo lee sus ofertas; la aceptación la hace M5 y el paso a `OCUPADO` se informa con `PATCH /conductores/{id}/estado`.
- `GET /conductores?disponible=true` responde `400` con el aviso de que se reemplazó por `estado`.
- Los mensajes de error salen con tildes en UTF-8; en la consola de Windows hay que fijar la codificación para leerlos bien.

## Referencias

- Contrato: `docs/contract/openapi.yaml`
- Modelo de datos: [data-model.md](./data-model.md)
- Decisiones: [research.md](./research.md)
- Contratos internos: [contracts/](./contracts/)
