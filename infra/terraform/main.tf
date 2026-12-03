resource "random_string" "suffix" {
  length  = 6
  upper   = false
  special = false
}

locals {
  name_prefix = "${var.project_name}-${var.environment}"
  unique_alnum = lower(
    replace("${var.project_name}${var.environment}${random_string.suffix.result}", "/[^a-z0-9]/", "")
  )

  api_app_name      = "ca-${local.name_prefix}-api"
  frontend_app_name = "ca-${local.name_prefix}-web"
  keycloak_app_name = "ca-${local.name_prefix}-keycloak"

  api_fqdn           = "${local.api_app_name}.${azurerm_container_app_environment.main.default_domain}"
  frontend_fqdn      = "${local.frontend_app_name}.${azurerm_container_app_environment.main.default_domain}"
  keycloak_fqdn      = "${local.keycloak_app_name}.${azurerm_container_app_environment.main.default_domain}"
  api_url            = "https://${local.api_fqdn}"
  frontend_url       = "https://${local.frontend_fqdn}"
  keycloak_url       = "https://${local.keycloak_fqdn}"
  keycloak_realm_url = "${local.keycloak_url}/realms/${var.keycloak_realm_name}"

  common_tags = merge(var.tags, {
    environment = var.environment
  })
}

resource "azurerm_resource_group" "main" {
  name     = "rg-${local.name_prefix}"
  location = var.location
  tags     = local.common_tags
}

resource "azurerm_log_analytics_workspace" "main" {
  name                = "law-${local.name_prefix}-${random_string.suffix.result}"
  location            = azurerm_resource_group.main.location
  resource_group_name = azurerm_resource_group.main.name
  sku                 = "PerGB2018"
  retention_in_days   = 30
  tags                = local.common_tags
}

resource "azurerm_container_registry" "main" {
  name                = substr("acr${local.unique_alnum}", 0, 50)
  resource_group_name = azurerm_resource_group.main.name
  location            = azurerm_resource_group.main.location
  sku                 = "Basic"
  admin_enabled       = false
  tags                = local.common_tags
}

resource "azurerm_user_assigned_identity" "acr_pull" {
  name                = "id-${local.name_prefix}-acrpull"
  resource_group_name = azurerm_resource_group.main.name
  location            = azurerm_resource_group.main.location
  tags                = local.common_tags
}

resource "azurerm_role_assignment" "acr_pull" {
  scope                = azurerm_container_registry.main.id
  role_definition_name = "AcrPull"
  principal_id         = azurerm_user_assigned_identity.acr_pull.principal_id
}

resource "azurerm_container_app_environment" "main" {
  name                       = "cae-${local.name_prefix}"
  location                   = azurerm_resource_group.main.location
  resource_group_name        = azurerm_resource_group.main.name
  log_analytics_workspace_id = azurerm_log_analytics_workspace.main.id
  infrastructure_subnet_id   = azurerm_subnet.container_apps.id
  tags                       = local.common_tags
}
