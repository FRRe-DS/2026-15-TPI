# Integración con el Keycloak compartido de M1

**Repo M1:** [`lucasbarbagallo/2026-TPI-M1`](https://github.com/lucasbarbagallo/2026-TPI-M1)
**Realm:** `ds-2026-realm`
**Imagen:** usar un tag inmutable `ghcr.io/lucasbarbagallo/2026-tpi-m1/keycloak:sha-<commit>`.
No usar `latest`: M1 puede republicar la imagen con otro realm, claves o roles.

M1 publica una imagen de Keycloak con el realm ya importado. Todos los módulos tienen que validar contra **una única instancia** (mismo `issuer` y mismo JWKS): una copia por módulo genera claves distintas.

## Roles del realm

Cada backend de módulo tiene su propio rol:

| Módulo | Rol | Uso en M3 |
|---|---|---|
| M2 | `clientes-be` | `POST /conductores/{id}/calificaciones` |
| M3 | `conductores-be` | Llamadas salientes de M3 |
| M4 | `ubicacion-be` | Lecturas: `GET /conductores`, detalle, `/estado`, `/ubicacion` |
| M5 | `solicitud-be` | `POST /solicitudes/ofertas/lotes` |

M3 sigue aceptando el rol local `servicio` para el entorno de desarrollo.

## Cliente de M3

El realm trae un cliente por grupo. Para el repo `2026-15-TPI` corresponde **`grupo-15`** (si el equipo es el Grupo 2, es `grupo-02`). El secreto está en `keycloak/realm-config/ds-2026-realm.json` del repo M1; es un secreto de prueba y no debe usarse fuera de la demo.

## Configuración local

En `.env`:

```env
M1_KEYCLOAK_IMAGE=ghcr.io/lucasbarbagallo/2026-tpi-m1/keycloak:sha-<commit>
M1_KEYCLOAK_PORT=8082
M1_KEYCLOAK_PUBLIC_URL=http://localhost:8082
M1_KEYCLOAK_ADMIN=admin
M1_KEYCLOAK_ADMIN_PASSWORD=<clave>
```

No hace falta cambiar `KEYCLOAK_REALM`, `KEYCLOAK_URL` ni `KEYCLOAK_PUBLIC_URL` en el `.env` global: el compose de integración aplica esos valores **solo al servicio `api`**. El frontend sigue usando el realm local `m3`.

Levantar la integración:

```bash
docker compose -f docker-compose.yml -f docker-compose.integracion.yml up -d
```

El Keycloak local (`keycloak`, puerto `8081`) también arranca porque el compose base lo necesita para el entorno local; en modo integración la API usa `m1-keycloak` y el local queda ocioso. El servicio `m1-keycloak` tiene un healthcheck contra el endpoint del realm en `8080`, y la API espera `service_healthy` antes de arrancar.

## Obtener tokens

```bash
# M3 (nuestro grupo): rol conductores-be
TOKEN_M3=$(curl -s -X POST \
  "http://localhost:8082/realms/ds-2026-realm/protocol/openid-connect/token" \
  -d "grant_type=client_credentials" \
  -d "client_id=grupo-15" \
  -d "client_secret=<secreto-de-grupo-15>" | jq -r .access_token)

# M4: rol ubicacion-be
TOKEN_M4=$(curl -s -X POST \
  "http://localhost:8082/realms/ds-2026-realm/protocol/openid-connect/token" \
  -d "grant_type=client_credentials" \
  -d "client_id=grupo-14" \
  -d "client_secret=<secreto-de-grupo-14>" | jq -r .access_token)

# M5: rol solicitud-be
TOKEN_M5=$(curl -s -X POST \
  "http://localhost:8082/realms/ds-2026-realm/protocol/openid-connect/token" \
  -d "grant_type=client_credentials" \
  -d "client_id=grupo-13" \
  -d "client_secret=<secreto-de-grupo-13>" | jq -r .access_token)

# M2: rol clientes-be
TOKEN_M2=$(curl -s -X POST \
  "http://localhost:8082/realms/ds-2026-realm/protocol/openid-connect/token" \
  -d "grant_type=client_credentials" \
  -d "client_id=grupo-17" \
  -d "client_secret=<secreto-de-grupo-17>" | jq -r .access_token)
```

Verificar el rol:

```bash
python - "$TOKEN_M5" <<'PY'
import base64, json, sys
p = sys.argv[1].split(".")[1]
print(json.loads(base64.urlsafe_b64decode(p + "=" * (-len(p) % 4))).get("roles"))
PY
```

## Probar M3 con cada rol

```bash
# M4 lee
curl -s "http://localhost:8080/api/v1/conductores" \
  -H "Authorization: Bearer $TOKEN_M4"

# M5 envía un lote
curl -s -X POST "http://localhost:8080/api/v1/solicitudes/ofertas/lotes" \
  -H "Authorization: Bearer $TOKEN_M5" \
  -H "Content-Type: application/json" \
  -d @lote.json

# M2 califica al conductor
curl -s -X POST \
  "http://localhost:8080/api/v1/conductores/a1f3c5d7-2b4e-4f60-8a91-3c5e7d9f0001/calificaciones" \
  -H "Authorization: Bearer $TOKEN_M2" \
  -H "Content-Type: application/json" \
  -d '{"id_viaje":"7b0e3a8e-4f7c-4d1a-9a52-1f0c2f9d6b11","puntaje":5}'
```

Un token de `clientes-be` contra el lote de ofertas, o de `solicitud-be` contra calificaciones, debe responder `403 SIN_PERMISOS`.

## Smoke con tokens reales

`scripts/smoke_m1.py` hace la prueba de punta a punta contra el Keycloak de M1:

```bash
export M1_GRUPO_14_SECRET=<secreto-de-grupo-14>   # M4
export M1_GRUPO_13_SECRET=<secreto-de-grupo-13>   # M5
export M1_GRUPO_17_SECRET=<secreto-de-grupo-17>   # M2
export M1_GRUPO_15_SECRET=<secreto-de-grupo-15>   # M3
python scripts/smoke_m1.py
```

Requiere el seed cargado y el conductor `a1f3c5d7-2b4e-4f60-8a91-3c5e7d9f0001`. El script pide tokens `client_credentials`, verifica el claim `roles` y prueba:

- M4 lee listado, detalle, estado y ubicación; recibe `403` en habilitación y vehículos.
- M5 envía un lote y recibe `200`; M2 no puede enviarlo (`403`).
- M2 califica al conductor y recibe `201`; M5 no puede calificarlo (`403`).

Si M5 o M2 devuelven `404`/`422`, el smoke falla y muestra el código: hay que revisar el seed o el cuerpo, no alcanza con que no sea `403`.

## App del conductor

El realm de M1 incluye el scope `m3-token`, los clientes `m3-bff` (confidencial, password grant), `m3-desarrollo` (público histórico) y `m3-front` (PKCE), y los usuarios de prueba `conductor.m3` (rol `CONDUCTOR`, `id_conductor`) y `operador.m3` (rol `OPERADOR`, `id_operador`). El PR #9 del repo M1 alineó `sub` con `id_conductor` para `conductor.m3` y agregó `m3-bff`.

Formatos de token que M3 acepta:

- **Módulos** (`client_credentials`, clientes `grupo-NN`): roles `*-be` en el claim `roles` de primer nivel.
- **Usuarios** (scope `m3-token`): roles en `realm_access.roles`, más `id_conductor` o `id_operador`.
- Los roles `CONDUCTOR` y `OPERADOR` del realm se leen como `conductor` y `operador`. `SERVICIO` no se mapea: M2 y M5 lo traen junto a su rol `*-be` y no equivale al `servicio` local. M3 no valida `aud`, porque el realm lo agrega según los scopes de cada grupo.

El BFF ya puede iniciar sesión contra M1 con el cliente confidencial `m3-bff` y su secreto; para M6 debe configurarse `M6_AUDIENCE=m3-bff`. El stack local sigue usando el realm `m3` y el cliente `m3-api`.

## Contrato

El repo M1 tiene `contratos/m3_conductores/openapi.yml` en **1.2.0**. Hay que actualizarlo a **3.0.1**:

1. Clonar el repo M1.
2. Copiar `docs/contract/openapi.yaml` de M3 sobre `contratos/m3_conductores/openapi.yml`.
3. Validar con `npx @apidevtools/swagger-cli validate contratos/m3_conductores/openapi.yml`.
4. Abrir un PR a `main` de M1.

## Notas

- No usar los secretos de prueba del realm público fuera de la demo.
- Si M1 cambia el realm, hay que reconstruir la imagen, publicar un tag `sha-<commit>` nuevo y avisar a todos los módulos.
- Si la instancia no corre en `localhost`, `KC_HOSTNAME` y `M1_KEYCLOAK_PUBLIC_URL` tienen que apuntar al mismo hostname público.
- El frontend no se redirige a M1 en este compose: sigue en `m3` hasta que M1 agregue roles/claims de app.
