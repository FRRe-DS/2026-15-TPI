# Acompana el recorrido manual de la exposicion. El conductor se maneja desde la
# app; este guion solo hace lo que corresponde a otros modulos:
#   - el cliente pide un viaje (M2 -> M5 -> M4 -> M3)
#   - M2 puntua al conductor (M2 -> M3)
#
# Uso, desde integracion-ghcr (con el stack levantado por .\start.ps1):
#   .\presentacion.ps1
#   .\presentacion.ps1 -Puntaje 2    # puntaje que se ofrece por defecto

param(
    [ValidateRange(1, 5)]
    [int]$Puntaje = 1
)

$ErrorActionPreference = 'Stop'
$demo = Join-Path $PSScriptRoot 'demo.ps1'
$conductorId = 'a1f3c5d7-2b4e-4f60-8a91-3c5e7d9f0001'

function Show-Titulo([string]$texto) {
    Write-Host ''
    Write-Host ('=' * 70) -ForegroundColor DarkCyan
    Write-Host " $texto" -ForegroundColor Cyan
    Write-Host ('=' * 70) -ForegroundColor DarkCyan
}

function Show-Vos([string]$texto) {
    Write-Host "  [VOS, EN LA APP] $texto" -ForegroundColor Yellow
}

function Read-Opcion([string]$texto) {
    Write-Host ''
    return "$(Read-Host "  >> $texto")".Trim().ToLower()
}

function Get-DatoM3([string]$sql) {
    return "$(docker exec m3-postgres-1 psql -U m3 -d m3 -tAc $sql)".Trim()
}

function Get-UltimoViajeCompletado {
    return Get-DatoM3 "select trip_id from evento_viaje_m6 where tipo='trip.completed' and driver_id='$conductorId' order by procesado_en desc limit 1"
}

# Devuelve $false si el usuario decide no pedir el viaje.
function Wait-ConductorDisponible {
    while ($true) {
        $estado = Get-DatoM3 "select estado from conductor where id_conductor='$conductorId'"
        if ($estado -eq 'DISPONIBLE') { return $true }
        Write-Host "  El conductor figura $estado en M3: tiene que estar DISPONIBLE." -ForegroundColor Red
        if ($estado -eq 'OCUPADO') {
            Write-Host '  Tiene un viaje abierto: finalizalo en la pantalla Viaje.' -ForegroundColor Red
        } else {
            Show-Vos 'Estado (Inicio) -> boton "Disponible".'
        }
        if ((Read-Opcion 'Enter para volver a revisar (q para salir)') -eq 'q') { return $false }
    }
}

function Request-Viaje {
    if (-not (Wait-ConductorDisponible)) { return $false }
    Write-Host '  El cliente esta pidiendo el viaje (tarda unos segundos)...'
    # "pedir" tambien libera reservas viejas en M4 y ubica al conductor cerca del origen.
    & $demo pedir | Out-Host
    Write-Host ''
    Write-Host '  OFERTA ENVIADA. Vence en 30 segundos.' -ForegroundColor Green
    return $true
}

function Send-PuntajeM2([string]$viajeAnterior) {
    while ($viajeAnterior -and (Get-UltimoViajeCompletado) -eq $viajeAnterior) {
        Write-Host '  M3 todavia no recibio el fin de ESTE viaje.' -ForegroundColor Red
        Show-Vos 'Viaje -> "Finalizar viaje".'
        if ((Read-Opcion 'Enter para volver a revisar (s para saltear la puntuacion)') -eq 's') { return }
    }
    Show-Vos 'Anota el puntaje actual en Estado (Inicio).'
    do {
        $valor = Read-Opcion "Estrellas que pone el cliente, de 1 a 5 (Enter = $Puntaje)"
        if (-not $valor) { $valor = "$Puntaje" }
    } until ($valor -match '^[1-5]$')
    & $demo calificar -Puntaje ([int]$valor) | Out-Host
    Write-Host ''
    Show-Vos 'Recarga la pantalla Estado (F5): cambio el promedio.'
}

Show-Titulo 'DEMO MANUAL - M3 Conductores'
Write-Host '  App del conductor : http://localhost:3000'
Write-Host '  Usuario           : conductor.m3'
Write-Host '  Contrasena        : conductor_pass'
Write-Host '  Mapa de M4        : http://localhost:3002'
Write-Host ''
Show-Vos 'Inicia sesion, toca "Disponible" y queda en la pantalla Pedidos.'
Write-Host '  La sesion dura 30 minutos (la configura .\demo.ps1 preparar-keycloak).' -ForegroundColor DarkGray

while ($true) {
    $opcion = Read-Opcion 'Enter para que llegue un PEDIDO (p = solo puntuar, q = salir)'
    if ($opcion -eq 'q') { break }
    if ($opcion -eq 'p') { Send-PuntajeM2 ''; continue }

    try {
        Show-Titulo 'PEDIDO: el cliente solicita un viaje'
        $anterior = Get-UltimoViajeCompletado
        if (-not (Request-Viaje)) { break }

        Show-Titulo 'TU TURNO: viaje manual'
        Show-Vos '1. Pedidos -> "Aceptar".'
        Show-Vos '2. Viaje -> "Registrar llegada".'
        Show-Vos '3. "Iniciar viaje" y mirar el mapa de M4.'
        Show-Vos '4. "Finalizar viaje" y calificar al cliente.'
        $opcion = Read-Opcion 'Enter cuando hayas FINALIZADO el viaje (r = se vencio, pedir otro)'
        if ($opcion -eq 'r') { continue }
        if ($opcion -eq 'q') { break }

        Show-Titulo 'PUNTUACION: M2 califica al conductor'
        Send-PuntajeM2 $anterior
    } catch {
        Write-Host "  Fallo: $($_.Exception.Message)" -ForegroundColor Red
        Write-Host '  Revisa que el stack este levantado (.\start.ps1) y volve a intentar.' -ForegroundColor Red
    }
}

Write-Host ''
Write-Host 'Fin de la demo.' -ForegroundColor Green
