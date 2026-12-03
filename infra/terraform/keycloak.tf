resource "azurerm_container_app" "keycloak" {
  name                         = local.keycloak_app_name
  container_app_environment_id = azurerm_container_app_environment.main.id
  resource_group_name          = azurerm_resource_group.main.name
  revision_mode                = "Single"
  tags                         = local.common_tags

  secret {
    name  = "postgres-admin-password"
    value = var.postgres_admin_password
  }

  secret {
    name  = "keycloak-db-password"
    value = random_password.keycloak_db.result
  }

  secret {
    name  = "keycloak-admin-password"
    value = var.keycloak_admin_password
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
    min_replicas = var.min_replicas
    max_replicas = 1

    init_container {
      name    = "keycloak-db-bootstrap"
      image   = "postgres:17-alpine"
      cpu     = 0.25
      memory  = "0.5Gi"
      command = ["/bin/sh", "-c"]
      args = [
        <<-EOT
          until pg_isready -h "$PGHOST" -p "$PGPORT" -U "$PGUSER" -d "$PGDATABASE"; do
            sleep 2
          done
          psql --no-password --set=ON_ERROR_STOP=1 \
            --set=db="$DB_NAME" --set=user="$DB_USER" --set=pass="$DB_PASSWORD" <<'SQL'
          SELECT format('CREATE ROLE %I LOGIN', :'user')
          WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = :'user') \gexec
          SELECT format('ALTER ROLE %I WITH LOGIN PASSWORD %L', :'user', :'pass') \gexec
          -- El administrador necesita SET ROLE para transferir la propiedad de
          -- los objetos creados por despliegues anteriores.
          SELECT format('GRANT %I TO %I', :'user', current_user) \gexec
          SELECT format('REVOKE ALL ON DATABASE %I FROM PUBLIC', :'db') \gexec
          SELECT format('GRANT CONNECT, TEMP ON DATABASE %I TO %I', :'db', :'user') \gexec
          SQL
          psql --no-password --set=ON_ERROR_STOP=1 --dbname "$DB_NAME" \
            --set=user="$DB_USER" <<'SQL'
          SELECT format('GRANT ALL ON SCHEMA public TO %I', :'user') \gexec
          SELECT format('ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO %I', :'user') \gexec
          SELECT format('ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON SEQUENCES TO %I', :'user') \gexec
          SELECT format('ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON FUNCTIONS TO %I', :'user') \gexec
          -- Bases creadas por el administrador: transferir los objetos existentes
          -- para que Alembic/Liquibase puedan ejecutar DDL con el rol de la app.
          SELECT format('REASSIGN OWNED BY %I TO %I', current_user, :'user') \gexec
          SELECT format('ALTER SCHEMA public OWNER TO %I', :'user') \gexec
          SQL
          psql --no-password --set=ON_ERROR_STOP=1 \
            --set=db="$DB_NAME" --set=user="$DB_USER" <<'SQL'
          SELECT format('ALTER DATABASE %I OWNER TO %I', :'db', :'user') \gexec
          SELECT format('REVOKE %I FROM %I', :'user', current_user) \gexec
          SQL
        EOT
      ]

      env {
        name  = "PGHOST"
        value = azurerm_postgresql_flexible_server.main.fqdn
      }

      env {
        name  = "PGPORT"
        value = "5432"
      }

      env {
        name  = "PGUSER"
        value = var.postgres_admin_username
      }

      env {
        name        = "PGPASSWORD"
        secret_name = "postgres-admin-password"
      }

      env {
        name  = "PGDATABASE"
        value = "postgres"
      }

      env {
        name  = "PGSSLMODE"
        value = "require"
      }

      env {
        name  = "DB_NAME"
        value = azurerm_postgresql_flexible_server_database.keycloak.name
      }

      env {
        name  = "DB_USER"
        value = local.keycloak_db_user
      }

      env {
        name        = "DB_PASSWORD"
        secret_name = "keycloak-db-password"
      }
    }

    container {
      name   = "keycloak"
      image  = var.keycloak_image
      cpu    = 0.5
      memory = "1Gi"
      args   = ["start"]

      env {
        name  = "KC_DB"
        value = "postgres"
      }

      env {
        name  = "KC_DB_URL"
        value = local.keycloak_jdbc_url
      }

      env {
        name  = "KC_DB_USERNAME"
        value = local.keycloak_db_user
      }

      env {
        name        = "KC_DB_PASSWORD"
        secret_name = "keycloak-db-password"
      }

      env {
        name  = "KC_BOOTSTRAP_ADMIN_USERNAME"
        value = var.keycloak_admin_username
      }

      env {
        name        = "KC_BOOTSTRAP_ADMIN_PASSWORD"
        secret_name = "keycloak-admin-password"
      }

      env {
        name  = "KC_PROXY_HEADERS"
        value = "xforwarded"
      }

      env {
        name  = "KC_HTTP_ENABLED"
        value = "true"
      }

      env {
        name  = "KC_HOSTNAME_STRICT"
        value = "false"
      }

      env {
        name  = "KC_HEALTH_ENABLED"
        value = "true"
      }

      env {
        name  = "KC_METRICS_ENABLED"
        value = "false"
      }

      startup_probe {
        transport               = "HTTP"
        port                    = 9000
        path                    = "/health/started"
        initial_delay           = 20
        interval_seconds        = 10
        timeout                 = 5
        failure_count_threshold = 24
      }

      liveness_probe {
        transport               = "HTTP"
        port                    = 9000
        path                    = "/health/live"
        interval_seconds        = 30
        timeout                 = 5
        failure_count_threshold = 3
      }

      readiness_probe {
        transport               = "HTTP"
        port                    = 9000
        path                    = "/health/ready"
        interval_seconds        = 15
        timeout                 = 5
        failure_count_threshold = 3
      }
    }
  }

  depends_on = [
    azurerm_private_endpoint.postgres,
    azurerm_private_dns_zone_virtual_network_link.postgres,
    azurerm_postgresql_flexible_server_database.keycloak,
  ]
}
