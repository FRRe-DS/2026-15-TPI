# Cierre de hallazgos de seguridad: PostgreSQL privado, XFF y Keycloak UUID

**PR:** `fix(seguridad): cerrar hallazgos de PostgreSQL privado, XFF y Keycloak UUID`

**PR base:** #197 (`fix/167-hallazgos-seguridad` → `dev`)

**Fecha:** Diciembre 2026

**Rama:** `fix/167-cierre-hallazgos-infra`

## Contexto

La PR #197 corrigió los hallazgos de exposición de PII en la landing, validación de
JWT/roles y alta de conductores. Esta PR apilada cierra los tres hallazgos restantes
detectados en la revisión de seguridad de la infraestructura y del rate limiting:

1. Bypass del rate limit mediante `X-Forwarded-For`.
2. PostgreSQL accesible públicamente y con credenciales de administrador compartidas.
3. Claims de Keycloak incompatibles con UUID por estar declarados como enteros.

La PR apunta a `fix/167-hallazgos-seguridad` para que, al mergear #197, estos cambios
queden incluidos en `dev` sin conflictos.

## Resumen de cambios

| Hallazgo | Comportamiento anterior | Comportamiento actual |
| --- | --- | --- |
| Rate limit por IP | Uvicorn confiaba en cualquier `X-Forwarded-For` (`FORWARDED_ALLOW_IPS="*"`). | La confianza está desactivada por defecto; en Azure Container Apps se usa solo el último valor agregado por el ingress. |
| PostgreSQL | Acceso público mediante firewall `0.0.0.0` y la API/Keycloak usaban el usuario administrador. | PostgreSQL solo por Private Endpoint en VNet; la API y Keycloak usan roles SQL separados de mínimo privilegio. |
| Keycloak UUID | Los claims `id_operador`/`id_conductor` se emitían como enteros y el perfil validaba `integer`. | Los claims se emiten como `String` y el perfil valida un patrón UUID; los usuarios semilla usan UUID. |

## 1. Rate limiting y `X-Forwarded-For`

### Cambio de comportamiento

- Se eliminó `--proxy-headers` de Uvicorn y `FORWARDED_ALLOW_IPS="*"` de Terraform.
- Se agregó `TRUST_X_FORWARDED_FOR`, desactivado por defecto.
- Con la confianza activada, `obtener_ip_cliente` toma únicamente el último valor de
  `X-Forwarded-For`, lo valida como IPv4/IPv6 y, si no es válido, usa la IP del peer ASGI.
- El resto de la cadena queda ignorado porque puede ser falsificado por el cliente.
- En Azure Container Apps la variable se activa porque el ingress agrega el último valor.

### Archivos principales

- `backend/app/api/configuracion.py`
- `backend/app/api/ip_cliente.py`
- `backend/app/api/seguridad.py`
- `backend/tests/api/test_ip_cliente.py`
- `backend/tests/api/test_rate_limit.py`
- `docker-compose.yml`
- `.env.example`
- `infra/terraform/app.tf`
- `infra/terraform/README.md`
- `specs/iteracion2-seguridad/{contracts/rate-limiting,data-model,plan,research}.md`

### Pruebas

- Unitarias del helper: valores confiables, cadena falsificada, IPv4/IPv6 y valores inválidos.
- Integración: dos clientes con el mismo XFF falsificado no comparten cuota; solo el valor
  agregado por el proxy confiable identifica al cliente.

## 2. PostgreSQL privado y roles separados

### Cambio de comportamiento

- Se creó una VNet con subred delegada para Container Apps y subred para Private Endpoints.
- PostgreSQL tiene `public_network_access_enabled = false` y se eliminó la regla de firewall
  que permitía servicios de Azure.
- El Container Apps Environment se integra a la VNet.
- Se creó una zona DNS privada `privatelink.postgres.database.azure.com` enlazada a la VNet.
- La API usa el rol `m3`; Keycloak usa el rol `keycloak`.
- Las contraseñas de ambos roles se generan con `random_password`.
- El usuario administrador de PostgreSQL queda reservado a los init containers de bootstrap,
  que crean/actualizan los roles, transfieren la propiedad de los objetos existentes y ajustan
  el ownership de schema y base.
- Los init containers son idempotentes y se ejecutan antes de la API y de Keycloak.
- Los Container Apps esperan explícitamente el enlace de la zona DNS privada a la VNet.

### Archivos principales

- `infra/terraform/network.tf`
- `infra/terraform/database.tf`
- `infra/terraform/app.tf`
- `infra/terraform/keycloak.tf`
- `infra/terraform/main.tf`
- `infra/terraform/variables.tf`
- `infra/terraform/README.md`
- `backend/tests/infra/test_terraform_seguridad.py`

### Pruebas y validación

- Test de regresión que verifica ausencia de firewall público, Private Endpoint, DNS privado,
  roles separados y ausencia de `FORWARDED_ALLOW_IPS`.
- `terraform fmt` y `terraform validate` ejecutados con Terraform 1.9.8 en Docker.

### Notas de despliegue

- En una instalación existente, revisar `terraform plan`: integrar el environment a una VNet
  puede recrear recursos.
- La base existente conserva sus datos. En el primer despliegue, el init container otorga
  temporalmente el rol de la app al administrador, ejecuta `REASSIGN OWNED` para transferir
  tablas, secuencias, vistas y funciones existentes, y luego revoca la membresía que otorgó. Sin esa
  transferencia, Alembic y Liquibase fallan con `permission denied` al ejecutar DDL sobre
  objetos creados por el administrador.
- La resolución de PostgreSQL depende de que la zona DNS privada esté enlazada a la VNet;
  los Container Apps ahora dependen de ese enlace para evitar una carrera en el primer deploy.

## 3. Keycloak: claims UUID

### Cambio de comportamiento

- Los mappers `id_operador` e `id_conductor` emiten `String` en lugar de `int`.
- El perfil de usuario valida un patrón UUID en lugar de `integer`.
- Los usuarios semilla usan UUID:
  - Operador: `6f0e9c1d-3b2a-4c7e-8d41-0a5b9e101001`
  - Conductor: `a1f3c5d7-2b4e-4f60-8a91-3c5e7d9f0001`

### Archivos principales

- `infra/terraform/templates/realm-azure.json.tftpl`
- `backend/tests/infra/test_realm_azure.py`
- `backend/tests/infra/test_keycloak_claim.py`

### Pruebas

- El test valida que el template sea JSON válido, que ambos mappers usen `String`, que los
  IDs semilla sean UUID y que el perfil no use la validación `integer`.

### Notas de despliegue

- `import-keycloak-realm.sh` solo importa el realm cuando no existe (409 Conflict).
- En un Keycloak existente hay que actualizar los mappers, el user profile y los atributos
  de los usuarios semilla, o recrear el realm en un entorno limpio.

## Verificación ejecutada

- `ruff check app tests`: OK.
- `ruff format --check app tests`: OK.
- Tests targeted: `31 passed`.
- Tests de infraestructura: `84 passed`.
- Backend sin integración/E2E: `1376 passed, 1 skipped, 422 deselected`.
- `docker compose config --quiet`: OK.
- `terraform fmt -check -recursive`: OK.
- `terraform validate`: OK.

## Riesgos y seguimiento

- No se ejecutó `terraform plan/apply` contra Azure por falta de credenciales y para evitar
  cambios reales de infraestructura.
- El cambio de red del Container Apps Environment puede requerir recrear el environment.
- La confianza en `X-Forwarded-For` debe permanecer desactivada fuera de un proxy/plataforma
  que garantice el último valor de la cadena.
- Falta verificar en un despliegue real de Azure Container Apps que el ingress agrega la IP
  del cliente como último valor de `X-Forwarded-For`. Las pruebas actuales simulan ese
  comportamiento; conviene repetir la prueba con una cabecera falsificada antes de confiar
  en la cuota por IP en producción.
