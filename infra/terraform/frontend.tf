resource "azurerm_container_app" "frontend" {
  name                         = local.frontend_app_name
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
    name  = "keycloak-client-secret"
    value = var.keycloak_m3_client_secret
  }

  secret {
    name  = "m3-operador-password"
    value = var.m3_operador_password
  }

  ingress {
    external_enabled = true
    target_port      = 3000
    transport        = "http"

    traffic_weight {
      latest_revision = true
      percentage      = 100
    }
  }

  template {
    min_replicas = var.min_replicas
    max_replicas = 1

    container {
      name   = "m3-frontend"
      image  = "${azurerm_container_registry.main.login_server}/${var.frontend_image_name}:${var.frontend_image_tag}"
      cpu    = 0.5
      memory = "1Gi"

      env {
        name  = "API_URL"
        value = "${local.api_url}/api/v1"
      }

      env {
        name  = "KEYCLOAK_URL"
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
        name        = "KEYCLOAK_CLIENT_SECRET"
        secret_name = "keycloak-client-secret"
      }

      env {
        name  = "TEST_USER"
        value = var.m3_operador_username
      }

      env {
        name        = "TEST_PASSWORD"
        secret_name = "m3-operador-password"
      }

      startup_probe {
        transport               = "HTTP"
        port                    = 3000
        path                    = "/"
        initial_delay           = 10
        interval_seconds        = 10
        timeout                 = 5
        failure_count_threshold = 15
      }

      liveness_probe {
        transport               = "HTTP"
        port                    = 3000
        path                    = "/"
        interval_seconds        = 30
        timeout                 = 5
        failure_count_threshold = 3
      }

      readiness_probe {
        transport               = "HTTP"
        port                    = 3000
        path                    = "/"
        interval_seconds        = 15
        timeout                 = 5
        failure_count_threshold = 3
      }
    }
  }

  lifecycle {
    # Permite que GitHub Actions actualice la imagen de m3-frontend mediante
    # `az containerapp update --container-name m3-frontend` sin que Terraform la revierta.
    ignore_changes = [
      template[0].container[0].image,
    ]
  }

  depends_on = [
    azurerm_role_assignment.acr_pull,
    azurerm_container_app.api,
    azurerm_container_app.keycloak,
  ]
}
