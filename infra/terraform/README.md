# Despliegue en Azure con Terraform y GitHub Actions (M3 · Equipo 15)

Esta carpeta aprovisiona la infraestructura completa del microservicio **M3 (Conductores y Vehículos)** en **Azure Container Apps** sin modificar el funcionamiento local con Docker Compose.

## Arquitectura en Azure

| Componente | Servicio Azure | Detalles clave |
| --- | --- | --- |
| **Backend (`m3-api`) + Redis local** | Azure Container Apps (`ca-<prefix>-api`) | Contenedor único (compatible con entornos Express): inicia `redis-server` local en `127.0.0.1:6379` para rate limiting, un contenedor de inicialización crea el rol SQL de mínimo privilegio, transfiere la propiedad de los objetos existentes y ejecuta `alembic upgrade head` (+ seed idempotente opcional) y levanta FastAPI en puerto `8080` con `TRUST_X_FORWARDED_FOR=true` (solo el último valor de `X-Forwarded-For`, agregado por el ingress) y probe `/salud`. |
| **Frontend (`m3-frontend`)** | Azure Container Apps (`ca-<prefix>-web`) | Next.js en puerto `3000`, HTTPS automático, cookie de sesión `httpOnly` + `secure` (`NODE_ENV=production`), consume `API_URL` y `KEYCLOAK_URL` por HTTPS. |
| **Keycloak (M1)** | Azure Container Apps (`ca-<prefix>-keycloak`) | `quay.io/keycloak/keycloak:26.8.1`, contenedor único (`args = ["start"]`), conectado a la base `keycloak` con `?sslmode=require`, probes en puerto `9000`. |
| **Base de datos** | Azure Database for PostgreSQL Flexible Server | PostgreSQL 16, SKU `B_Standard_B1ms` (750 h/mes gratis en Azure for Students), bases `m3` y `keycloak` con roles SQL separados, TLS obligatorio (`sslmode=require`) y acceso privado por Private Endpoint dentro de la VNet (sin firewall público). |
| **Registro Docker** | Azure Container Registry (ACR) | SKU `Basic`, `admin_enabled = false`, pull sin contraseñas vía User-Assigned Managed Identity (`AcrPull`). |
| **Observabilidad** | Log Analytics Workspace | SKU `PerGB2018` (5 GB/mes gratis), conectado al Container Apps Environment. |
| **CI/CD** | GitHub Actions (`.github/workflows/deploy-azure.yml`) | Autenticación OIDC sin contraseñas, tests de backend y frontend, `docker build/push` de ambas imágenes al ACR y `az containerapp update`. |

---

## Prerrequisitos

- Azure CLI (`az`)
- Terraform `>= 1.6.0`
- Docker
- `python3` y `curl` (para `import-keycloak-realm.sh`)

---

## 1. Verificar regiones y proveedores (Azure for Students)

En suscripciones **Azure for Students** la política de la cuenta restringe las regiones permitidas y `B_Standard_B1ms` puede no tener cupo en todas:

```bash
az login

# 1. Consultar regiones permitidas por tu suscripción
az policy assignment list \
  --query "[?parameters.listOfAllowedLocations != null].parameters.listOfAllowedLocations.value" \
  -o json

# 2. Verificar en qué región permitida hay cupo para PostgreSQL B_Standard_B1ms
for r in chilecentral canadacentral eastus2 centralus mexicocentral; do
  echo "=== $r ==="
  az postgres flexible-server list-skus --location "$r" \
    --query "[0].supportedServerEditions[?name=='Burstable'].supportedServerSkus[?name=='Standard_B1ms'].{sku:name, status:status}" \
    -o table 2>/dev/null || true
done

# 3. Registrar proveedores necesarios (solo la primera vez)
az provider register --namespace Microsoft.App --wait
az provider register --namespace Microsoft.OperationalInsights --wait
```

---

## 2. Secuencia de despliegue inicial

> La base PostgreSQL ya no acepta conexiones públicas. Terraform crea una VNet, integra el
> Container Apps Environment y publica PostgreSQL por Private Endpoint. Si actualizás una
> instalación anterior, revisá el `terraform plan`: el cambio de red del environment puede
> recrear recursos.

```bash
# 1. Preparar variables (completar regiones permitidas y claves seguras)
cd infra/terraform
cp terraform.tfvars.example terraform.tfvars
terraform init

# 2. Crear primero el ACR (evita fallos de revisión con ACR vacío)
terraform apply -target=azurerm_container_registry.main

# 3. Construir y subir las imágenes iniciales de backend y frontend (desde la raíz del repo)
cd ../..
ACR_NAME=$(terraform -chdir=infra/terraform output -raw acr_name)
ACR_SERVER=$(terraform -chdir=infra/terraform output -raw acr_login_server)
az acr login --name "$ACR_NAME"

docker build -f backend/Dockerfile -t "${ACR_SERVER}/m3-backend:latest" .
docker push "${ACR_SERVER}/m3-backend:latest"

docker build -t "${ACR_SERVER}/m3-frontend:latest" ./frontend
docker push "${ACR_SERVER}/m3-frontend:latest"

# 4. Desplegar PostgreSQL, Keycloak, API + Redis sidecar y Frontend
cd infra/terraform
terraform apply

# 5. Importar el realm `m3` en Keycloak (solo se hace 1 vez)
KEYCLOAK_ADMIN_PASSWORD="<password-admin-keycloak>" \
KEYCLOAK_M3_CLIENT_SECRET="<client-secret-m3-api>" \
M3_OPERADOR_PASSWORD="<password-operador>" \
M3_CONDUCTOR_PASSWORD="<password-conductor>" \
M3_SERVICIO_PASSWORD="<password-servicio>" \
./import-keycloak-realm.sh

# 6. Obtener URLs públicas HTTPS
terraform output frontend_url
terraform output api_url
terraform output keycloak_url
```

> Si en un primer intento fallido quedó algún Container App huérfano fuera del state (`already exists`), eliminalo con `az containerapp delete --name <app-name> --resource-group <rg-name> --yes` y volvé a ejecutar `terraform apply`.

---

## 3. Configurar CI/CD con GitHub Actions (OIDC)

Crear una identidad federada OIDC en Azure (una sola vez), reemplazando `<OWNER/REPO>`, `<RG_NAME>` y `<ACR_NAME>`:

```bash
SUBSCRIPTION_ID=$(az account show --query id -o tsv)
TENANT_ID=$(az account show --query tenantId -o tsv)

APP_ID=$(az ad app create --display-name "gh-actions-m3-equipo15" --query appId -o tsv)
SP_ID=$(az ad sp create --id "$APP_ID" --query id -o tsv)

az ad app federated-credential create --id "$APP_ID" --parameters '{
  "name": "github-main",
  "issuer": "https://token.actions.githubusercontent.com",
  "subject": "repo:<OWNER/REPO>:ref:refs/heads/main",
  "description": "GitHub Actions deploy M3 desde main",
  "audiences": ["api://AzureADTokenExchange"]
}'

az role assignment create \
  --assignee-object-id "$SP_ID" \
  --assignee-principal-type ServicePrincipal \
  --role Contributor \
  --scope "/subscriptions/${SUBSCRIPTION_ID}/resourceGroups/<RG_NAME>"

ACR_ID=$(az acr show --name "<ACR_NAME>" --resource-group "<RG_NAME>" --query id -o tsv)
az role assignment create \
  --assignee-object-id "$SP_ID" \
  --assignee-principal-type ServicePrincipal \
  --role AcrPush \
  --scope "$ACR_ID"

echo "AZURE_CLIENT_ID=$APP_ID"
echo "AZURE_TENANT_ID=$TENANT_ID"
echo "AZURE_SUBSCRIPTION_ID=$SUBSCRIPTION_ID"
```

Cargar en GitHub (**Settings → Secrets and variables → Actions**):

- **Secrets**:
  - `AZURE_CLIENT_ID`
  - `AZURE_TENANT_ID`
  - `AZURE_SUBSCRIPTION_ID`
- **Variables**:
  - `AZURE_RESOURCE_GROUP` (`terraform output -raw resource_group_name`)
  - `AZURE_ACR_NAME` (`terraform output -raw acr_name`)
  - `AZURE_ACR_LOGIN_SERVER` (`terraform output -raw acr_login_server`)
  - `AZURE_API_APP_NAME` (`terraform output -raw api_app_name`)
  - `AZURE_FRONTEND_APP_NAME` (`terraform output -raw frontend_app_name`)
  - Opcionales: `AZURE_API_IMAGE_NAME` (default `m3-backend`), `AZURE_FRONTEND_IMAGE_NAME` (default `m3-frontend`)

Luego podés disparar **Actions → Deploy · M3 a Azure Container Apps → Run workflow** (eligiendo `all`, `backend` o `frontend`).

---

## 4. Operación y ahorro de créditos

- Para minimizar costo en Azure for Students, podés definir `min_replicas = 0` en `terraform.tfvars` y ejecutar `terraform apply` (agrega un *cold start* de ~15–40 s al primer request).
- Para eliminar todos los recursos y frenar completamente el consumo:
  ```bash
  cd infra/terraform
  terraform destroy
  ```
