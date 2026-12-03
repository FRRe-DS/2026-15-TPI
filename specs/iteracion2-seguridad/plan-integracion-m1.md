# Plan de integración M3 ↔ M1 (Keycloak compartido y contratos)

**Fecha:** 2026-11-30
**Base:** `dev` `55cfcbe` (contrato 3.0.1) y repo M1 [`lucasbarbagallo/2026-TPI-M1`](https://github.com/lucasbarbagallo/2026-TPI-M1) (`main` `a560d09`).
**Estado (2026-11-30):** fases 2 y 3 implementadas en la PR #145; las fases 1, 4, 5 y 6 dependen del repo M1 o de un acuerdo con M1.
**Área:** identidad, contratos e integración. No toca Frontend.

## 1. Qué es el repo M1

No es (todavía) una API de identidad. Es el **repo común de contratos + la imagen de Keycloak compartida**:

- `contratos/mX_.../openapi.yml`: copia del contrato de cada módulo, validada con `swagger-cli`.
- `keycloak/`: Dockerfile, `docker-compose.yml` y `realm-config/ds-2026-realm.json`.
- `.github/workflows/keycloak-imagen.yml`: publica `ghcr.io/lucasbarbagallo/2026-tpi-m1/keycloak:latest` en cada push a `main`.
- README: cada módulo debe validar contra **una única instancia compartida** de Keycloak, con el mismo `issuer` y la misma URL de JWKS. Una copia por módulo genera claves distintas y no sirve.

## 2. Qué trae el realm `ds-2026-realm`

- **Roles por backend de módulo**: `clientes-be` (M2), `conductores-be` (M3), `ubicacion-be` (M4), `solicitud-be` (M5), `viajes-be` (M6), `tarifas-be` (M7), `notificaciones-be` (M8), `reservas-be` (M9).
- **Clientes por grupo**: `grupo-01` a `grupo-17`, confidenciales, con `serviceAccountsEnabled=true`, `directAccessGrantsEnabled=true` y secreto en el JSON.
- Cada `service-account-grupo-XX` tiene el rol de su módulo. Para M3:
  - `grupo-02` → `conductores-be` (Grupo 2)
  - `grupo-15` → `conductores-be` (Grupo 15)
  - Por el nombre del repo (`2026-15-TPI`), nos corresponde **`grupo-15`**.
- **No hay** roles de usuario `conductor`, `operador` ni `cliente`; **no hay** mappers `id_conductor`/`id_operador`; **no hay** usuarios de conductor/operador con credenciales conocidas. Solo hay un `test-user` con roles por defecto.
- Los tokens traen `realm_access.roles` (y además `roles` por los client scopes). Nuestro código lee `realm_access.roles`, así que ve el rol del módulo.

## 3. La diferencia con lo que tenemos hoy

| Tema | M3 hoy | M1 |
|---|---|---|
| Realm | `m3` | `ds-2026-realm` |
| Issuer | `http://localhost:8081/realms/m3` | `http://localhost:8080/realms/ds-2026-realm` (o el host que se defina) |
| Cliente | `m3-api` (password grant) | `grupo-15` (client credentials + password grant) |
| Rol de servicio | `servicio` | `conductores-be` (M3); cada módulo tiene el suyo |
| Claims de dominio | `id_conductor`, `id_operador` | no existen todavía |
| Usuarios de app | `conductor.m3`, `operador.m3` | solo `test-user` |

**Consecuencia:** si apuntamos M3 a M1 tal cual, un token de `grupo-15` trae `conductores-be` y nuestro código responde `403` (no conoce ese rol). Además, la app del conductor no tiene usuario ni claim `id_conductor` en M1.

## 4. Arquitectura propuesta

```text
                    ┌─────────────────────────────┐
                    │  Keycloak compartido (M1)   │
                    │  realm ds-2026-realm        │
                    │  issuer público único       │
                    └─────────────┬───────────────┘
                                  │ JWKS / tokens
        ┌─────────────────────────┼─────────────────────────┐
        │                         │                         │
   M4 (ubicacion-be)       M5 (solicitud-be)         M2 (clientes-be)
        │                         │                         │
        └────────────► M3 API ◄───┴─────────────────────────┘
                    (valida M1)
```

- **M4 → M3** con token `ubicacion-be`: lecturas (`GET /conductores`, detalle, `/estado`, `/ubicacion`).
- **M5 → M3** con token `solicitud-be`: `POST /solicitudes/ofertas/lotes`.
- **M2 → M3** con token `clientes-be`: `POST /conductores/{id}/calificaciones`.
- **M3 → otros** con token `conductores-be` (nuestro `grupo-15`), cuando haga falta.
- **App del conductor**: token de usuario de M1 con rol `conductor` y claim `id_conductor` (hay que agregarlos en M1).

Esto, además, resuelve la duda P2 del issue #135: M1 ya separa por módulo; M3 deja de aceptar un `servicio` genérico y acepta el rol del módulo que llama.

## 5. Cambios en M3 (Fase 1: servicio a servicio)

### 5.1 Configuración

El compose de integración aplica estos valores **solo al servicio `api`**; no se cambia el `.env` global para no romper el frontend local:

```env
KEYCLOAK_REALM=ds-2026-realm
KEYCLOAK_URL=http://m1-keycloak:8080        # JWKS interno
KEYCLOAK_PUBLIC_URL=http://localhost:8082   # issuer público (o el host compartido)
```

`KC_HOSTNAME` de la instancia M1 debe ser exactamente `KEYCLOAK_PUBLIC_URL`. Si M1 corre en otro puerto/host, los dos valores cambian juntos. El frontend sigue apuntando al realm local `m3` hasta que M1 agregue los roles/claims de app.

### 5.2 Roles

Agregar en `backend/app/aplicacion/politicas/acceso.py`:

```python
ROL_M1_CLIENTES = "clientes-be"
ROL_M1_UBICACION = "ubicacion-be"
ROL_M1_SOLICITUD = "solicitud-be"
ROL_M1_CONDUCTORES = "conductores-be"  # rol propio, para llamadas salientes
```

Y separar las lecturas:

- `ROLES_LECTURA_CONDUCTOR` = `operador`, `conductor`, `servicio` (habilitación, vehículos y tipos de servicio).
- `ROLES_LECTURA_CONDUCTOR_M4` = la anterior + `ubicacion-be` (detalle, estado y ubicación).
- `ROLES_LISTAR_CONDUCTORES` incluye `ubicacion-be` (listado).

Y mapear:

| Operación M3 | Roles aceptados |
|---|---|
| Lecturas de M4 (`GET /conductores`, detalle, `/estado`, `/ubicacion`) | `operador`, `conductor` propio, `servicio`, `ubicacion-be` |
| `POST /solicitudes/ofertas/lotes` | `servicio`, `solicitud-be` |
| `POST /conductores/{id}/calificaciones` | `servicio`, `clientes-be` |
| `POST /conductores/{id}/calificaciones-cliente` | `conductor` propio, `operador` |

Mantener `servicio` durante la transición para no romper el entorno local.

### 5.3 Compose

Agregar `docker-compose.integracion.yml` con el Keycloak de M1:

```yaml
services:
  m1-keycloak:
    image: ${M1_KEYCLOAK_IMAGE:?M1_KEYCLOAK_IMAGE debe estar configurada con un tag inmutable}
    environment:
      KEYCLOAK_ADMIN: ${M1_KEYCLOAK_ADMIN:-admin}
      KEYCLOAK_ADMIN_PASSWORD: ${M1_KEYCLOAK_ADMIN_PASSWORD:?M1_KEYCLOAK_ADMIN_PASSWORD debe estar configurada}
      KC_HOSTNAME: ${M1_KEYCLOAK_PUBLIC_URL:-http://localhost:8082}
      KC_HOSTNAME_STRICT: "false"
      KC_HTTP_ENABLED: "true"
    ports:
      - "${M1_KEYCLOAK_PORT:-8082}:8080"
    healthcheck:
      test:
        [
          "CMD",
          "bash",
          "-c",
          "{ printf 'GET /realms/ds-2026-realm/.well-known/openid-configuration HTTP/1.0\\r\\nHost: localhost\\r\\n\\r\\n' >&0; grep -E 'HTTP/1[.][01] 200'; } 0<>/dev/tcp/localhost/8080",
        ]
      interval: 10s
      timeout: 5s
      retries: 30
      start_period: 40s
    networks:
      - m3

  api:
    environment:
      KEYCLOAK_URL: http://m1-keycloak:8080
      KEYCLOAK_PUBLIC_URL: ${M1_KEYCLOAK_PUBLIC_URL:-http://localhost:8082}
      KEYCLOAK_REALM: ds-2026-realm
    depends_on:
      m1-keycloak:
        condition: service_healthy
```

El healthcheck pega contra el endpoint del realm en `8080`, que es el que consumen la API y el smoke; no depende del puerto de management. Se usa un archivo separado (no un perfil) para que el compose base y el CI no exijan `M1_KEYCLOAK_ADMIN_PASSWORD` ni la imagen. El override de `api` evita cambiar el `.env` global y mantiene el frontend en `m3`. Evitar el choque con el Keycloak local (`8081`) y con la API (`8080`).

```bash
docker compose -f docker-compose.yml -f docker-compose.integracion.yml up -d
```

### 5.4 Pruebas

- Obtener un token de `grupo-15` con `client_credentials` y verificar `realm_access.roles = ["conductores-be"]`.
- Con tokens de `grupo-14` (M4), `grupo-13` (M5) y `grupo-17` (M2), probar las operaciones correspondientes.
- `scripts/smoke_m1.py`: M5 debe recibir `200` al enviar el lote y M2 `201` al calificar; `404`/`422` son fallos, no "autorizado sin datos". Requiere el seed cargado.
- Test de integración que levante M1 Keycloak y M3, y recorra: M5 manda lote → M4 lee → M2 califica.
- Negativos: token de `clientes-be` en `POST /solicitudes/ofertas/lotes` → `403`; token de `solicitud-be` en calificaciones → `403`.

## 6. Contratos (repo M1)

`contratos/m3_conductores/openapi.yml` está en **1.2.0** (IDs enteros, sin ofertas ni calificaciones). Hay que actualizarlo a **3.0.1**.

Pasos:

1. Clonar `https://github.com/lucasbarbagallo/2026-TPI-M1`.
2. Copiar `docs/contract/openapi.yaml` de M3 a `contratos/m3_conductores/openapi.yml`.
3. Validar con `npx @apidevtools/swagger-cli validate contratos/m3_conductores/openapi.yml`.
4. Abrir un PR a `main` de M1.

Cuando cambie nuestro contrato, repetir el PR. Opcional: agregar un script en M3 que compare ambos archivos y falle si divergen.

## 7. App del conductor (Fase 2: usuarios)

M1 tiene que agregar en `realm-config/ds-2026-realm.json`:

1. Roles de realm `conductor` y `operador` (o `conductores-app`/`operadores-app`, si prefieren no mezclar con los `-be`).
2. Atributos de usuario `id_conductor` y `id_operador`.
3. Protocol mappers `id_conductor` e `id_operador` (`oidc-usermodel-attribute-mapper`, `jsonType.label: String`, `access.token.claim: true`).
4. Usuarios de prueba:
   - `conductor.m3` con rol `conductor`, `id_conductor = a1f3c5d7-2b4e-4f60-8a91-3c5e7d9f0001` y contraseña de prueba.
   - `operador.m3` con rol `operador` e `id_operador` UUID.
5. Asignar esos roles a los clientes de la app (o a un cliente `m3-app` con `directAccessGrantsEnabled=true`).

Mientras eso no esté, la app sigue usando el realm local `m3`. La convivencia se resuelve con **dos issuers confiables** en M3 (M1 y M3) o manteniendo la app en M3 y los servicios en M1. Recomiendo lo primero solo como transición; el objetivo es que la app también use M1.

## 8. Qué pedirle a M1

- Cliente confirmado: `grupo-15` para este repositorio. M1 ya agregó el cliente
  confidencial `m3-bff` para el BFF y alineó `sub` con `id_conductor`.
- Agregar los roles/claims/usuarios de app de la sección 7.
- Confirmar el `issuer` público de la instancia compartida (hoy `http://localhost:8080/realms/ds-2026-realm`; si se expone en LAN, un hostname fijo).
- Publicar la imagen de Keycloak (ya está en GHCR) y avisar cuando cambie el realm.
- Revisar el PR del contrato M3 3.0.1.
- No usar los secretos de prueba del realm público fuera del entorno de prueba; para la demo alcanza, pero hay que rotarlos si se publica algo real.

## 9. Runbook rápido

```bash
# 1. Levantar el Keycloak de M1 (tag inmutable; no usar latest)
docker run --rm -p 8082:8080 \
  -e KEYCLOAK_ADMIN="${M1_KEYCLOAK_ADMIN:-admin}" \
  -e KEYCLOAK_ADMIN_PASSWORD="${M1_KEYCLOAK_ADMIN_PASSWORD:?}" \
  -e KC_HOSTNAME=http://localhost:8082 \
  "${M1_KEYCLOAK_IMAGE:?}"

# 2. Token de M3 (nuestro grupo)
TOKEN=$(curl -s -X POST \
  "http://localhost:8082/realms/ds-2026-realm/protocol/openid-connect/token" \
  -d "grant_type=client_credentials" \
  -d "client_id=grupo-15" \
  -d "client_secret=<secreto del realm M1>" | jq -r .access_token)

# 3. Ver roles
python - "$TOKEN" <<'PY'
import base64, json, sys
p = sys.argv[1].split(".")[1]
print(json.loads(base64.urlsafe_b64decode(p + "=" * (-len(p) % 4)))["realm_access"]["roles"])
PY

# 4. Probar M3 con un token de M4/M5/M2 (grupo-14/13/17) y el endpoint que corresponda
```

## 10. Fases y backlog

| Fase | Qué | Depende de | Estado |
|---|---|---|---|
| 1 | Actualizar `contratos/m3_conductores/openapi.yml` a 3.0.1 (PR a M1) | — | Pendiente (repo M1) |
| 2 | Agregar `docker-compose.integracion.yml` con Keycloak M1 + override de la API | — | Implementado en #145 |
| 3 | Mapear roles `clientes-be`/`solicitud-be`/`ubicacion-be` en M3 + tests | 2 | Implementado en #145 |
| 4 | Pedir a M1 roles/claims/usuarios de app (`conductor`, `operador`, `id_conductor`, `id_operador`) | M1 | Pendiente (M1) |
| 5 | Migrar la app del conductor a M1 y retirar el realm local del entorno de integración | 4 | Pendiente (M1) |
| 6 | Runbook conjunto con M2/M4/M5/M6 y CI de contrato contra M1 | 1–5 | Pendiente |

## 11. Riesgos

| Riesgo | Impacto | Mitigación |
|---|---|---|
| M1 cambia el realm o los roles | Los tokens dejan de servir | Versionar el realm, avisar por PR y probar en CI |
| Dos Keycloak con claves distintas | `401` por `iss`/firma | Una sola instancia compartida; `KEYCLOAK_PUBLIC_URL` único |
| Secretos de clientes públicos | Cualquiera puede pedir tokens de prueba | Solo entorno de prueba; rotar para demo publicada |
| App sin `id_conductor` en M1 | La app no puede llamar a M3 | Fase 4; mientras tanto, realm local |
| Contrato de M1 desactualizado | Validación contra 1.2.0 | PR de contrato 3.0.1 y check de divergencia |
