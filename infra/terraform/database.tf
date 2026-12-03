resource "random_password" "m3_db" {
  length           = 32
  special          = true
  override_special = "!#%*-_=+"
}

resource "random_password" "keycloak_db" {
  length           = 32
  special          = true
  override_special = "!#%*-_=+"
}

resource "azurerm_postgresql_flexible_server" "main" {
  name                          = substr("psql-${local.name_prefix}-${coalesce(var.postgres_location, var.location)}-${random_string.suffix.result}", 0, 63)
  resource_group_name           = azurerm_resource_group.main.name
  location                      = coalesce(var.postgres_location, var.location)
  version                       = var.postgres_version
  administrator_login           = var.postgres_admin_username
  administrator_password        = var.postgres_admin_password
  sku_name                      = var.postgres_sku_name
  storage_mb                    = 32768
  backup_retention_days         = 7
  geo_redundant_backup_enabled  = false
  public_network_access_enabled = false
  tags                          = local.common_tags

  lifecycle {
    ignore_changes = [zone]
  }
}

resource "azurerm_postgresql_flexible_server_database" "m3" {
  name      = "m3"
  server_id = azurerm_postgresql_flexible_server.main.id
  charset   = "UTF8"
  collation = "en_US.utf8"
}

resource "azurerm_postgresql_flexible_server_database" "keycloak" {
  name      = "keycloak"
  server_id = azurerm_postgresql_flexible_server.main.id
  charset   = "UTF8"
  collation = "en_US.utf8"
}

locals {
  m3_db_user       = "m3"
  keycloak_db_user = "keycloak"
  m3_database_url = (
    "postgresql+psycopg://${local.m3_db_user}:${urlencode(random_password.m3_db.result)}"
    + "@${azurerm_postgresql_flexible_server.main.fqdn}:5432/"
    + "${azurerm_postgresql_flexible_server_database.m3.name}?sslmode=require"
  )
  keycloak_jdbc_url = (
    "jdbc:postgresql://${azurerm_postgresql_flexible_server.main.fqdn}:5432/"
    + "${azurerm_postgresql_flexible_server_database.keycloak.name}?sslmode=require"
  )
}
