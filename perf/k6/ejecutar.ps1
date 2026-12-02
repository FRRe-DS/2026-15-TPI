param(
    [ValidateSet("humo", "base", "intermedio", "alto", "extremo")]
    [string]$Escenario = "base",
    [switch]$UsarDocker
)

$ErrorActionPreference = "Stop"

$Raiz = (Resolve-Path (Join-Path $PSScriptRoot "..\..")).Path
$EnvFile = Join-Path $PSScriptRoot ".env.k6"
$ResultadosDir = Join-Path $PSScriptRoot "resultados"

if (-not (Test-Path $ResultadosDir)) {
    New-Item -ItemType Directory -Path $ResultadosDir | Out-Null
}

if (Test-Path $EnvFile) {
    Get-Content $EnvFile | ForEach-Object {
        $linea = $_.Trim()
        if ($linea -and -not $linea.StartsWith("#") -and $linea.Contains("=")) {
            $partes = $linea.Split("=", 2)
            $clave = $partes[0].Trim()
            $valor = $partes[1].Trim().Trim('"').Trim("'")
            [Environment]::SetEnvironmentVariable($clave, $valor, "Process")
        }
    }
}

$env:ESCENARIO = $Escenario
$env:K6_OUT_DIR = "perf/k6/resultados"
$CsvPath = "perf/k6/resultados/$Escenario-metricas.csv"

Push-Location $Raiz
try {
    $k6Local = Get-Command k6 -ErrorAction SilentlyContinue
    if ($k6Local -and -not $UsarDocker) {
        Write-Host "==> Ejecutando k6 local (escenario: $Escenario)" -ForegroundColor Cyan
        & k6 run --out "csv=$CsvPath" perf/k6/main.js
    }
    else {
        Write-Host "==> Ejecutando k6 via Docker (escenario: $Escenario)" -ForegroundColor Cyan
        $envArgs = @()
        foreach ($var in @(
            "API_BASE_URL", "KEYCLOAK_URL", "KEYCLOAK_REALM", "KEYCLOAK_CLIENT_ID",
            "KEYCLOAK_CLIENT_SECRET", "K6_USERNAME", "K6_PASSWORD", "K6_ACCESS_TOKEN",
            "SEED_CONDUCTOR_ID", "ESCENARIO", "PAUSA_SEGUNDOS", "K6_OUT_DIR"
        )) {
            $val = [Environment]::GetEnvironmentVariable($var, "Process")
            if ($null -ne $val -and $val -ne "") {
                $envArgs += @("-e", "$var=$val")
            }
        }
        & docker run --rm `
            --add-host=host.docker.internal:host-gateway `
            -v "${Raiz}:/workspace" `
            -w /workspace `
            @envArgs `
            grafana/k6:0.55.0 run --out "csv=$CsvPath" perf/k6/main.js
    }
}
finally {
    Pop-Location
}
