resource "azurerm_container_app" "api" {
  name                         = local.api_app_name
  container_app_environment_id = azurerm_container_app_environment.main.id
  resource_group_name          = azurerm_resource_group.main.name
  revision_mode                = "Single"
  tags                         = local.common_tags

  identity {
    type         = "UserAssigned"
    identity_ids = [azurerm_user_assigned_identity.acr_pull.id]
  }

  registry {
    server   = azurerm_container_registry.main.login_server
    identity = azurerm_user_assigned_identity.acr_pull.id
  }

  secret {
    name  = "database-url"
    value = "postgresql+psycopg://${urlencode(var.postgres_admin_username)}:${urlencode(var.postgres_admin_password)}@${azurerm_postgresql_flexible_server.main.fqdn}:5432/${azurerm_postgresql_flexible_server_database.m3.name}?sslmode=require"
  }

  secret {
    name  = "redis-password"
    value = var.redis_password
  }

  secret {
    name  = "rate-limit-hmac-secret"
    value = var.rate_limit_hmac_secret
  }

  dynamic "secret" {
    for_each = var.otel_exporter_otlp_headers != "" ? [1] : []
    content {
      name  = "otel-exporter-otlp-headers"
      value = var.otel_exporter_otlp_headers
    }
  }

  ingress {
    external_enabled = true
    target_port      = 8080
    transport        = "http"

    traffic_weight {
      latest_revision = true
      percentage      = 100
    }
  }

  template {
    # Mantener max_replicas = 1 porque Redis corre local en el contenedor para rate limiting.
    min_replicas = var.min_replicas
    max_replicas = 1

    container {
      name    = "m3-api"
      image   = "${azurerm_container_registry.main.login_server}/${var.api_image_name}:${var.api_image_tag}"
      cpu     = 0.5
      memory  = "1Gi"
      command = ["/bin/sh", "-c"]
      args = [
        "redis-server --bind 127.0.0.1 --port 6379 --dir /tmp --save \"\" --appendonly no --requirepass \"$${REDIS_PASSWORD}\" --daemonize yes && alembic -c /app/infra/migraciones/alembic.ini upgrade head && if [ \"$${RUN_SEED_ON_START:-false}\" = \"true\" ]; then python /app/infra/seed/cargar_datos.py; fi && exec uvicorn app.api.main:app --host 0.0.0.0 --port 8080 --proxy-headers"
      ]

      env {
        name        = "DATABASE_URL"
        secret_name = "database-url"
      }

      env {
        name  = "KEYCLOAK_URL"
        value = local.keycloak_url
      }

      env {
        name  = "KEYCLOAK_PUBLIC_URL"
        value = local.keycloak_url
      }

      env {
        name  = "KEYCLOAK_REALM"
        value = var.keycloak_realm_name
      }

      env {
        name  = "KEYCLOAK_CLIENT_ID"
        value = var.keycloak_m3_client_id
      }

      env {
        name  = "KEYCLOAK_CLIENTES_PERMITIDOS"
        value = var.keycloak_clientes_permitidos
      }

      env {
        name  = "REDIS_URL"
        value = "redis://127.0.0.1:6379/0"
      }

      env {
        name        = "REDIS_PASSWORD"
        secret_name = "redis-password"
      }

      env {
        name        = "RATE_LIMIT_HMAC_SECRET"
        secret_name = "rate-limit-hmac-secret"
      }

      env {
        name  = "RATE_LIMIT_ANON_REQUESTS"
        value = tostring(var.rate_limit_anon_requests)
      }

      env {
        name  = "RATE_LIMIT_PREAUTH_REQUESTS"
        value = tostring(var.rate_limit_preauth_requests)
      }

      env {
        name  = "RATE_LIMIT_AUTH_REQUESTS"
        value = tostring(var.rate_limit_auth_requests)
      }

      env {
        name  = "RATE_LIMIT_WINDOW_SECONDS"
        value = tostring(var.rate_limit_window_seconds)
      }

      env {
        name  = "LOG_LEVEL"
        value = var.log_level
      }

      env {
        name  = "UBICACION_SIMULADA_LATITUD"
        value = var.ubicacion_simulada_latitud
      }

      env {
        name  = "UBICACION_SIMULADA_LONGITUD"
        value = var.ubicacion_simulada_longitud
      }

      env {
        name  = "RUN_SEED_ON_START"
        value = tostring(var.run_seed_on_start)
      }

      env {
        name  = "FORWARDED_ALLOW_IPS"
        value = "*"
      }

      env {
        name  = "M3_OTEL_ENABLED"
        value = tostring(var.m3_otel_enabled)
      }

      env {
        name  = "OTEL_SERVICE_NAME"
        value = var.otel_service_name
      }

      dynamic "env" {
        for_each = var.otel_exporter_otlp_endpoint != "" ? [1] : []
        content {
          name  = "OTEL_EXPORTER_OTLP_ENDPOINT"
          value = var.otel_exporter_otlp_endpoint
        }
      }

      env {
        name  = "OTEL_EXPORTER_OTLP_PROTOCOL"
        value = var.otel_exporter_otlp_protocol
      }

      dynamic "env" {
        for_each = var.otel_exporter_otlp_headers != "" ? [1] : []
        content {
          name        = "OTEL_EXPORTER_OTLP_HEADERS"
          secret_name = "otel-exporter-otlp-headers"
        }
      }

      env {
        name  = "OTEL_SEMCONV_STABILITY_OPT_IN"
        value = var.otel_semconv_stability_opt_in
      }

      startup_probe {
        transport               = "HTTP"
        port                    = 8080
        path                    = "/salud"
        initial_delay           = 10
        interval_seconds        = 10
        timeout                 = 5
        failure_count_threshold = 18
      }

      liveness_probe {
        transport               = "HTTP"
        port                    = 8080
        path                    = "/salud"
        interval_seconds        = 30
        timeout                 = 5
        failure_count_threshold = 3
      }

      readiness_probe {
        transport               = "HTTP"
        port                    = 8080
        path                    = "/salud"
        interval_seconds        = 15
        timeout                 = 5
        failure_count_threshold = 3
      }
    }
  }

  lifecycle {
    # Permite que GitHub Actions actualice la imagen de m3-api mediante
    # `az containerapp update --container-name m3-api` sin que Terraform la revierta.
    ignore_changes = [
      template[0].container[0].image,
    ]
  }

  depends_on = [
    azurerm_role_assignment.acr_pull,
    azurerm_postgresql_flexible_server_firewall_rule.allow_azure_services,
    azurerm_postgresql_flexible_server_database.m3,
    azurerm_container_app.keycloak,
  ]
}
