# Levanta M1, M3 (apuntando a M1) y los demás módulos, en orden.
# Por defecto M3 usa la imagen publicada en GHCR para API/migraciones/seed;
# el frontend se sigue construyendo localmente.
# Uso:
#   .\start.ps1
#   .\start.ps1 -BuildM3   # construye el backend de M3 en lugar de usar GHCR
#   .\start.ps1 -SinEventos  # sin RabbitMQ (M3 no se entera de los viajes de M6)

param(
    [switch]$SinEventos,
    [switch]$BuildM3
)

$ErrorActionPreference = "Continue"
$root = Split-Path -Parent $PSScriptRoot

if (-not (Test-Path (Join-Path $PSScriptRoot ".env"))) {
    throw "Falta integracion-ghcr/.env. Copiá .env.example y completá los secretos."
}

# 1. Red compartida (respeta INTEGRACION_NETWORK del .env)
$network = "tpi-integracion"
$envPath = Join-Path $PSScriptRoot ".env"
$lineaRed = Get-Content $envPath | Where-Object { $_ -match '^\s*INTEGRACION_NETWORK\s*=' } | Select-Object -First 1
if ($lineaRed) {
    $network = ($lineaRed -split '=', 2)[1].Trim()
}
$filtroRed = "name=^" + [regex]::Escape($network) + "$"
$red = docker network ls --filter $filtroRed --format '{{.Name}}'
if ($red -notcontains $network) {
    docker network create $network | Out-Null
    if ($LASTEXITCODE -ne 0) {
        throw "No se pudo crear la red $network."
    }
}

# 2. M1
Set-Location $PSScriptRoot
docker compose up -d m1-keycloak

Write-Host "Esperando a que M1 responda en http://localhost:8082 ..."
$listo = $false
for ($i = 0; $i -lt 60; $i++) {
    try {
        $config = Invoke-RestMethod "http://localhost:8082/realms/ds-2026-realm/.well-known/openid-configuration" -TimeoutSec 3
        if ($config.issuer) { $listo = $true; break }
    } catch {
        Start-Sleep -Seconds 2
    }
}
if (-not $listo) {
    throw "M1 no respondió. Revisá 'docker compose logs m1-keycloak'."
}

# 3. M3 con el override de M1 y, salvo -BuildM3, con la imagen de GHCR
Set-Location $root
$m3Files = @("-f", "docker-compose.yml", "-f", "integracion-ghcr/compose.m3-m1.yml")
if ($BuildM3) {
    & docker compose @m3Files up -d --build
} else {
    $m3Files += @("-f", "integracion-ghcr/compose.m3-image.yml")
    # El frontend no está publicado: se reconstruye para no reusar una imagen vieja.
    & docker compose @m3Files build frontend
    if ($LASTEXITCODE -ne 0) { throw "No se pudo construir el frontend de M3." }
    & docker compose @m3Files up -d
}

# 4. Resto de los módulos
Set-Location $PSScriptRoot
if ($SinEventos) {
    docker compose up -d --build
} else {
    docker compose --profile eventos up -d --build
}

Write-Host ""
Write-Host "Listo. Servicios:"
Write-Host "  M1 Keycloak : http://localhost:8082"
Write-Host "  M3 API      : http://localhost:8080/salud"
Write-Host "  M3 front    : http://localhost:3000"
Write-Host "  M4 API      : http://localhost:8004/health/ready"
Write-Host "  M4 front    : http://localhost:3002"
Write-Host "  M5 API      : http://localhost:8005/health/ready"
Write-Host "  M6 API      : http://localhost:3006/health"
Write-Host "  M2 API      : http://localhost:8002/health"
