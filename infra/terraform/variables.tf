variable "project_name" {
  description = "Nombre base del proyecto (solo minúsculas y números, sin guiones largos)."
  type        = string
  default     = "m3equipo15"
}

variable "environment" {
  description = "Nombre del entorno (ej. dev, staging, prod)."
  type        = string
  default     = "prod"
}

variable "location" {
  description = "Región de Azure permitida por la suscripción donde se desplegarán Container Apps y ACR."
  type        = string
  default     = "chilecentral"
}

variable "postgres_location" {
  description = "Región opcional exclusiva para PostgreSQL Flexible Server (si es null, usa `location`)."
  type        = string
  default     = null
}

variable "postgres_version" {
  description = "Versión mayor de Azure Database for PostgreSQL Flexible Server."
  type        = string
  default     = "16"
}

variable "postgres_admin_username" {
  description = "Usuario administrador de Azure Database for PostgreSQL."
  type        = string
  default     = "m3admin"
}

variable "postgres_admin_password" {
  description = "Contraseña del administrador de PostgreSQL (mín. 8 caracteres, mayúsculas, minúsculas y números)."
  type        = string
  sensitive   = true
}

variable "postgres_sku_name" {
  description = "SKU de Azure PostgreSQL Flexible Server (B_Standard_B1ms entra en Azure for Students)."
  type        = string
  default     = "B_Standard_B1ms"
}

variable "keycloak_admin_username" {
  description = "Usuario administrador inicial de Keycloak."
  type        = string
  default     = "admin"
}

variable "keycloak_admin_password" {
  description = "Contraseña del administrador inicial de Keycloak."
  type        = string
  sensitive   = true
}

variable "keycloak_image" {
  description = "Imagen Docker de Keycloak a desplegar."
  type        = string
  default     = "quay.io/keycloak/keycloak:26.8.1"
}

variable "keycloak_realm_name" {
  description = "Nombre del realm de Keycloak usado por M3."
  type        = string
  default     = "m3"
}

variable "keycloak_m3_client_id" {
  description = "Client ID confidencial de Keycloak usado por el frontend de M3."
  type        = string
  default     = "m3-api"
}

variable "keycloak_m3_client_secret" {
  description = "Client secret del cliente confidencial `m3-api` en Keycloak."
  type        = string
  sensitive   = true
}

variable "m3_operador_username" {
  description = "Usuario operador usado por el frontend para consultas de operador."
  type        = string
  default     = "operador.m3"
}

variable "m3_operador_password" {
  description = "Contraseña del usuario operador configurado en el realm de Keycloak."
  type        = string
  sensitive   = true
}

variable "api_image_name" {
  description = "Nombre del repositorio de la imagen del backend (FastAPI) en ACR."
  type        = string
  default     = "m3-backend"
}

variable "api_image_tag" {
  description = "Tag inicial de la imagen del backend en ACR."
  type        = string
  default     = "latest"
}

variable "frontend_image_name" {
  description = "Nombre del repositorio de la imagen del frontend (Next.js) en ACR."
  type        = string
  default     = "m3-frontend"
}

variable "frontend_image_tag" {
  description = "Tag inicial de la imagen del frontend en ACR."
  type        = string
  default     = "latest"
}

variable "redis_password" {
  description = "Contraseña de autenticación del servidor Redis local en el contenedor de la API."
  type        = string
  sensitive   = true
}

variable "rate_limit_hmac_secret" {
  description = "Secreto HMAC (>= 32 caracteres) para hashear identidades en el rate limiter."
  type        = string
  sensitive   = true

  validation {
    condition     = length(var.rate_limit_hmac_secret) >= 32
    error_message = "rate_limit_hmac_secret debe tener al menos 32 caracteres."
  }
}

variable "rate_limit_anon_requests" {
  description = "Límite de solicitudes anónimas por ventana."
  type        = number
  default     = 60
}

variable "rate_limit_preauth_requests" {
  description = "Límite de solicitudes pre-autenticación por IP y ventana."
  type        = number
  default     = 1000
}

variable "rate_limit_auth_requests" {
  description = "Límite de solicitudes autenticadas por JWT y ventana."
  type        = number
  default     = 120
}

variable "rate_limit_window_seconds" {
  description = "Duración de la ventana deslizante de rate limiting en segundos."
  type        = number
  default     = 60
}

variable "log_level" {
  description = "Nivel de logs del backend."
  type        = string
  default     = "INFO"
}

variable "ubicacion_simulada_latitud" {
  description = "Latitud simulada por defecto al salir de DESCONECTADO sin ubicación."
  type        = string
  default     = "-27.4511"
}

variable "ubicacion_simulada_longitud" {
  description = "Longitud simulada por defecto al salir de DESCONECTADO sin ubicación."
  type        = string
  default     = "-58.9867"
}

variable "run_seed_on_start" {
  description = "Si es true, ejecuta el seed idempotente (cargar_datos.py) al iniciar el backend."
  type        = bool
  default     = true
}

variable "min_replicas" {
  description = "Réplicas mínimas para API, Frontend y Keycloak (1 evita cold start; 0 minimiza costo en Azure for Students)."
  type        = number
  default     = 1

  validation {
    condition     = var.min_replicas >= 0 && var.min_replicas <= 1
    error_message = "min_replicas debe ser 0 o 1."
  }
}

variable "m3_otel_enabled" {
  description = "Habilita la exportación de telemetría OpenTelemetry desde el backend."
  type        = bool
  default     = false
}

variable "otel_service_name" {
  description = "Nombre del servicio reportado a OpenTelemetry."
  type        = string
  default     = "m3-conductores-grupo15"
}

variable "otel_exporter_otlp_endpoint" {
  description = "Endpoint OTLP de destino (ej. Grafana Cloud OTLP gateway)."
  type        = string
  default     = ""
}

variable "otel_exporter_otlp_protocol" {
  description = "Protocolo de exportación OTLP (ej. http/protobuf)."
  type        = string
  default     = "http/protobuf"
}

variable "otel_exporter_otlp_headers" {
  description = "Headers de autenticación OTLP en formato URL-encoded (ej. Authorization=Basic%20<CODIGO_BASE64>)."
  type        = string
  sensitive   = true
  default     = ""
}

variable "otel_semconv_stability_opt_in" {
  description = "Opt-in de convenciones semánticas de OpenTelemetry."
  type        = string
  default     = "http"
}

variable "tags" {
  description = "Etiquetas comunes aplicadas a todos los recursos de Azure."
  type        = map(string)
  default = {
    project    = "tpi-m3-equipo15"
    managed_by = "terraform"
  }
}
