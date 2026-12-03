# Detiene los módulos de integración y M3.
# Uso:
#   .\stop.ps1
#   .\stop.ps1 -Volumes   # además borra los volúmenes de datos

param(
    [switch]$Volumes
)

$root = Split-Path -Parent $PSScriptRoot
$extra = @()
if ($Volumes) { $extra += "-v" }

Set-Location $PSScriptRoot
docker compose --profile eventos down @extra

Set-Location $root
docker compose `
    -f docker-compose.yml `
    -f integracion-ghcr/compose.m3-m1.yml `
    -f integracion-ghcr/compose.m3-image.yml `
    down @extra
