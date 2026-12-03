# Guion ejecutable de la demo de integración.
#
# Uso, desde integracion-ghcr:
#   .\demo.ps1 preparar-keycloak   # una vez por entorno (rol y scope de la demo)
#   .\demo.ps1 reset               # conductor DISPONIBLE y sin reserva en M4
#   .\demo.ps1 solicitud           # crea una solicitud en M5 y espera la oferta
#   .\demo.ps1 aceptar             # acepta la oferta y crea el viaje en M6
#   .\demo.ps1 completar           # arrived -> start (QR simulado) -> complete
#   .\demo.ps1 cancelar-viaje      # cancela desde el cliente y verifica el evento
#   .\demo.ps1 estado              # resumen de M3, M4, M5 y M6
#   .\demo.ps1 eventos             # cola de RabbitMQ, eventos de M6 y estado en M5
#
# No imprime secretos. Guarda el estado de la demo en %TEMP%\tpi-integracion-demo.json.

param(
    [ValidateSet(
        'preparar-keycloak',
        'arreglar-esquema',
        'reset',
        'solicitud',
        'aceptar',
        'nuevo',
        'completar',
        'cancelar-viaje',
        'estado',
        'eventos',
        'token-m4',
        'token-m5',
        'token-cliente',
        'pedir',
        'calificar'
    )]
    [string]$Accion = 'estado',

    [ValidateRange(1, 5)]
    [int]$Puntaje = 3
)

$ErrorActionPreference = 'Stop'

$script:Here = $PSScriptRoot
$script:Root = Split-Path -Parent $PSScriptRoot
$script:EnvPath = Join-Path $PSScriptRoot '.env'
$script:RootEnvPath = Join-Path $script:Root '.env'
$script:StatePath = Join-Path $env:TEMP 'tpi-integracion-demo.json'

$script:KC = 'http://localhost:8082'
$script:Realm = 'ds-2026-realm'
$script:M2 = 'http://localhost:8002/api/v1'
$script:M3 = 'http://localhost:8080/api/v1'
$script:M4 = 'http://localhost:8004/api/v1'
$script:M5 = 'http://localhost:8005/api/v1'
$script:M6 = 'http://localhost:3006/api/v1'
$script:ConductorId = 'a1f3c5d7-2b4e-4f60-8a91-3c5e7d9f0001'
$script:ClienteId = 'c1e00000-0000-4000-8000-000000000001'
$script:UbicacionLat = -27.4511
$script:UbicacionLon = -58.9867
# El conductor arranca a unas cuadras del origen para ver el recorrido en el mapa.
$script:InicioLat = -27.4466
$script:InicioLon = -58.9822

function Write-Step([string]$texto) {
    Write-Host ""
    Write-Host "==> $texto" -ForegroundColor Cyan
}

function Get-EnvValue([string]$path, [string]$name) {
    if (-not (Test-Path $path)) { return $null }
    $line = Get-Content $path | Where-Object { $_ -match "^\s*$([regex]::Escape($name))\s*=" } | Select-Object -First 1
    if (-not $line) { return $null }
    return ($line -split '=', 2)[1].Trim()
}

function Invoke-Form([string]$url, [hashtable]$campos) {
    return Invoke-RestMethod -Method Post -Uri $url -Body $campos -TimeoutSec 20
}

function Invoke-Api {
    param(
        [string]$Method,
        [string]$Url,
        [string]$Token,
        [object]$Body,
        [hashtable]$Headers
    )
    $h = @{}
    if ($Token) { $h['Authorization'] = "Bearer $Token" }
    if ($Headers) {
        foreach ($k in $Headers.Keys) { $h[$k] = $Headers[$k] }
    }
    $p = @{ Method = $Method; Uri = $Url; Headers = $h; TimeoutSec = 20 }
    if ($null -ne $Body) {
        $p['ContentType'] = 'application/json'
        $p['Body'] = ($Body | ConvertTo-Json -Depth 8 -Compress)
    }
    return Invoke-RestMethod @p
}

function Get-AdminToken {
    $pass = Get-EnvValue $script:EnvPath 'M1_KEYCLOAK_ADMIN_PASSWORD'
    if ([string]::IsNullOrWhiteSpace($pass)) {
        $pass = Get-EnvValue $script:RootEnvPath 'M1_KEYCLOAK_ADMIN_PASSWORD'
    }
    if ([string]::IsNullOrWhiteSpace($pass)) {
        throw "Falta M1_KEYCLOAK_ADMIN_PASSWORD en integracion-ghcr/.env o en .env."
    }
    $r = Invoke-Form "$($script:KC)/realms/master/protocol/openid-connect/token" @{
        grant_type = 'password'
        client_id  = 'admin-cli'
        username   = 'admin'
        password   = $pass
    }
    return $r.access_token
}

function Get-ClientSecret([string]$clientId) {
    $admin = Get-AdminToken
    $clients = Invoke-Api -Method Get -Url "$($script:KC)/admin/realms/$($script:Realm)/clients?clientId=$clientId" -Token $admin
    $client = $clients | ForEach-Object { $_ } | Where-Object { $_.clientId -eq $clientId } | Select-Object -First 1
    if (-not $client) { throw "No existe el cliente $clientId en el realm $($script:Realm)." }
    if ([string]::IsNullOrWhiteSpace($client.secret)) { throw "El cliente $clientId no tiene secreto." }
    return $client.secret
}

function Get-ServiceToken([string]$clientId) {
    $secret = Get-ClientSecret $clientId
    $r = Invoke-Form "$($script:KC)/realms/$($script:Realm)/protocol/openid-connect/token" @{
        grant_type    = 'client_credentials'
        client_id     = $clientId
        client_secret = $secret
    }
    return $r.access_token
}

function Get-UserToken([string]$username, [string]$password, [string]$clientId = 'm3-desarrollo') {
    $r = Invoke-Form "$($script:KC)/realms/$($script:Realm)/protocol/openid-connect/token" @{
        grant_type = 'password'
        client_id  = $clientId
        username   = $username
        password   = $password
    }
    return $r.access_token
}

function Get-TokenRol([string]$token) {
    $partes = $token.Split('.')
    $payload = $partes[1].Replace('-', '+').Replace('_', '/')
    while ($payload.Length % 4) { $payload += '=' }
    return [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($payload)) | ConvertFrom-Json
}

function Read-DemoState {
    if (-not (Test-Path $script:StatePath)) { return $null }
    return Get-Content $script:StatePath -Raw | ConvertFrom-Json
}

function Save-DemoState($estado) {
    $estado | ConvertTo-Json -Depth 8 | Set-Content -Path $script:StatePath -Encoding UTF8
}

function Get-ConductorToken { return Get-UserToken 'conductor.m3' 'conductor_pass' }
function Get-ClienteToken { return Get-UserToken 'cliente1' 'cliente1-contrasena-de-desarrollo' }
function Get-OperadorToken { return Get-UserToken 'operador.m3' 'operador_pass' }

function Get-M3Estado([string]$token) {
    return Invoke-Api -Method Get -Url "$($script:M3)/conductores/$($script:ConductorId)/estado" -Token $token
}

function Get-M4Cercanos([string]$token) {
    $query = "origen_latitud=$($script:UbicacionLat)&origen_longitud=$($script:UbicacionLon)&tipo_vehiculo=AUTO&radio_km=10&limite=100"
    return Invoke-Api -Method Get -Url "$($script:M4)/conductores/cercanos?$query" -Token $token
}

function Get-M5Solicitud([string]$token, [string]$solicitudId) {
    return Invoke-Api -Method Get -Url "$($script:M5)/solicitudes/$solicitudId" -Token $token
}

function Get-M6Viaje([string]$token, [string]$viajeId) {
    $resp = Invoke-WebRequest -Method Get -Uri "$($script:M6)/trips/$viajeId" -Headers @{ Authorization = "Bearer $token" }
    return @{ etag = ($resp.Headers.ETag | Select-Object -First 1); json = ($resp.Content | ConvertFrom-Json) }
}

function Find-M6ViajePorSolicitud([string]$token, [string]$solicitudId) {
    # El listado de M6 no siempre expone requestId; se usa como pista y, si no
    # coincide, el guion cae a la base de M5 para obtener el viaje_id.
    $lista = Invoke-Api -Method Get -Url "$($script:M6)/trips?page=1&pageSize=100" -Token $token
    $items = $lista.items
    if ($null -eq $items) { return $null }
    return $items | Where-Object { $_.requestId -eq $solicitudId } | Select-Object -First 1
}

function Get-M5ViajeId([string]$solicitudId) {
    $u = Get-EnvValue $script:EnvPath 'M5_DB_USER'
    $p = Get-EnvValue $script:EnvPath 'M5_DB_PASSWORD'
    $db = Get-EnvValue $script:EnvPath 'M5_DB_NAME'
    if (-not $u -or -not $p -or -not $db) { return $null }
    $prev = $ErrorActionPreference
    $ErrorActionPreference = 'Continue'
    $out = docker exec -e MYSQL_PWD=$p tpi-integracion-m5-mysql-1 mysql -N -B -u $u $db -e "SELECT viaje_id FROM solicitudes WHERE solicitud_id='$solicitudId';" 2>$null
    $dockerCode = $LASTEXITCODE
    $ErrorActionPreference = $prev
    if ($dockerCode -ne 0 -or -not $out) { return $null }
    $viaje = ($out | Select-Object -First 1).Trim()
    if ([string]::IsNullOrWhiteSpace($viaje) -or $viaje -eq 'NULL') { return $null }
    return $viaje
}

function Show-Resumen {
    Write-Step "M3 - estado del conductor"
    $conductor = Get-ConductorToken
    $estadoM3 = Get-M3Estado $conductor
    "estado=$($estadoM3.estado) vehiculo=$($estadoM3.id_vehiculo_activo)"

    Write-Step "M4 - candidatos cercanos"
    $t03 = Get-ServiceToken 'grupo-03'
    $cercanos = Get-M4Cercanos $t03
    $lista = @($cercanos.conductores)
    "candidatos=$($lista.Count)"
    $lista | ForEach-Object { "  $($_.conductor_id) a $($_.distancia_origen_km) km" }

    $demo = Read-DemoState
    if ($demo -and $demo.solicitud_id) {
        $t02 = Get-ServiceToken 'grupo-02'
        Write-Step "M5 - solicitud $($demo.solicitud_id)"
        $sol = Get-M5Solicitud $t02 $demo.solicitud_id
        "estado=$($sol.estado) conductor=$($sol.conductor_id)"

        if ($demo.viaje_id) {
            Write-Step "M6 - viaje $($demo.viaje_id)"
            $viaje = Get-M6Viaje $conductor $demo.viaje_id
            "estado=$($viaje.json.state) requestId=$($viaje.json.requestId) driverId=$($viaje.json.driverId)"
            if ($viaje.json.distanceKm) { "distancia=$($viaje.json.distanceKm) km" }
        }
    }
}

function Preparar-Keycloak {
    Write-Step 'Ajustes de Keycloak para la demo'
    $admin = Get-AdminToken

    # 1. Rol ubicacion-be para el service account de grupo-13 (M5).
    $clients13 = Invoke-Api -Method Get -Url "$($script:KC)/admin/realms/$($script:Realm)/clients?clientId=grupo-13" -Token $admin
    $client13 = $clients13 | ForEach-Object { $_ } | Where-Object { $_.clientId -eq 'grupo-13' } | Select-Object -First 1
    $sa = Invoke-Api -Method Get -Url "$($script:KC)/admin/realms/$($script:Realm)/clients/$($client13.id)/service-account-user" -Token $admin
    $roles = Invoke-Api -Method Get -Url "$($script:KC)/admin/realms/$($script:Realm)/users/$($sa.id)/role-mappings/realm" -Token $admin
    if ($roles | Where-Object { $_.name -eq 'ubicacion-be' }) {
        "grupo-13 / ubicacion-be: ya estaba"
    } else {
        $rol = Invoke-Api -Method Get -Url "$($script:KC)/admin/realms/$($script:Realm)/roles/ubicacion-be" -Token $admin
        $json = '[{"id":"' + $rol.id + '","name":"' + $rol.name + '"}]'
        Invoke-RestMethod -Method Post `
            -Uri "$($script:KC)/admin/realms/$($script:Realm)/users/$($sa.id)/role-mappings/realm" `
            -Headers @{ Authorization = "Bearer $admin" } `
            -ContentType 'application/json' -Body $json | Out-Null
        "grupo-13 / ubicacion-be: agregado"
    }

    # 2. Scope m5-token en los default scopes de m3-desarrollo (audiencia grupo-13).
    $clientsM3 = Invoke-Api -Method Get -Url "$($script:KC)/admin/realms/$($script:Realm)/clients?clientId=m3-desarrollo" -Token $admin
    $clientM3 = $clientsM3 | ForEach-Object { $_ } | Where-Object { $_.clientId -eq 'm3-desarrollo' } | Select-Object -First 1
    $scopes = Invoke-Api -Method Get -Url "$($script:KC)/admin/realms/$($script:Realm)/client-scopes" -Token $admin
    $scope = $scopes | ForEach-Object { $_ } | Where-Object { $_.name -eq 'm5-token' } | Select-Object -First 1
    $defaults = Invoke-Api -Method Get -Url "$($script:KC)/admin/realms/$($script:Realm)/clients/$($clientM3.id)/default-client-scopes" -Token $admin
    if ($defaults | ForEach-Object { $_ } | Where-Object { $_.name -eq 'm5-token' }) {
        "m3-desarrollo / m5-token: ya estaba"
    } else {
        Invoke-RestMethod -Method Put `
            -Uri "$($script:KC)/admin/realms/$($script:Realm)/clients/$($clientM3.id)/default-client-scopes/$($scope.id)" `
            -Headers @{ Authorization = "Bearer $admin" } | Out-Null
        "m3-desarrollo / m5-token: agregado"
    }

    # 3. Audiencia m3-bff en el scope m3-token (la exige el BFF para M6).
    $scopesM3 = Invoke-Api -Method Get -Url "$($script:KC)/admin/realms/$($script:Realm)/client-scopes" -Token $admin
    $scopeM3 = $scopesM3 | ForEach-Object { $_ } | Where-Object { $_.name -eq 'm3-token' } | Select-Object -First 1
    $mappers = Invoke-Api -Method Get -Url "$($script:KC)/admin/realms/$($script:Realm)/client-scopes/$($scopeM3.id)/protocol-mappers/models" -Token $admin
    if ($mappers | ForEach-Object { $_ } | Where-Object { $_.name -eq 'audiencia m3-bff' }) {
        "m3-token / audiencia m3-bff: ya estaba"
    } else {
        $mapper = @{
            name           = 'audiencia m3-bff'
            protocol       = 'openid-connect'
            protocolMapper = 'oidc-audience-mapper'
            config         = @{
                'included.custom.audience'   = 'm3-bff'
                'access.token.claim'         = 'true'
                'id.token.claim'             = 'false'
                'introspection.token.claim'  = 'true'
            }
        }
        Invoke-Api -Method Post `
            -Url "$($script:KC)/admin/realms/$($script:Realm)/client-scopes/$($scopeM3.id)/protocol-mappers/models" `
            -Token $admin -Body $mapper | Out-Null
        "m3-token / audiencia m3-bff: agregado"
    }

    # 4. Sesion de la app del conductor: 30 minutos para no cortar la exposicion.
    #    Solo cambia el cliente m3-desarrollo del Keycloak local.
    if ($clientM3.attributes.'access.token.lifespan' -eq '1800') {
        "m3-desarrollo / sesion de 30 minutos: ya estaba"
    } else {
        $clientM3.attributes | Add-Member -NotePropertyName 'access.token.lifespan' -NotePropertyValue '1800' -Force
        Invoke-Api -Method Put -Url "$($script:KC)/admin/realms/$($script:Realm)/clients/$($clientM3.id)" -Token $admin -Body $clientM3 | Out-Null
        "m3-desarrollo / sesion de 30 minutos: configurada"
    }

    # M5 cachea el token de servicio: hay que reiniciarlo para que tome el rol nuevo.
    Write-Step 'Recreando m5-api para limpiar el cache de tokens'
    $prev = $ErrorActionPreference
    $ErrorActionPreference = 'Continue'
    Push-Location $script:Here
    docker compose up -d --force-recreate m5-api 2>&1 | Out-Null
    $dockerCode = $LASTEXITCODE
    Pop-Location
    $ErrorActionPreference = $prev
    if ($dockerCode -ne 0) { Write-Warning 'No se pudo recrear m5-api; hacelo a mano.' }
    Start-Sleep -Seconds 6
}

function Arreglar-Esquema {
    Write-Step 'M3 - índice de la outbox compatible con el ON CONFLICT'
    $dbPass = Get-EnvValue $script:RootEnvPath 'M3_DB_PASSWORD'
    if ([string]::IsNullOrWhiteSpace($dbPass)) {
        throw 'Falta M3_DB_PASSWORD en el .env de la raíz.'
    }
    $sql = "DROP INDEX IF EXISTS uq_aviso_m4_pendiente; CREATE UNIQUE INDEX uq_aviso_m4_pendiente ON aviso_m4 (id_conductor, tipo) WHERE estado::varchar = 'PENDIENTE'::varchar;"
    $prev = $ErrorActionPreference
    $ErrorActionPreference = 'Continue'
    docker exec -e PGPASSWORD=$dbPass m3-postgres-1 psql -U m3 -d m3 -v ON_ERROR_STOP=1 -c $sql 2>&1 |
        ForEach-Object { $_.ToString().Trim() }
    $dockerCode = $LASTEXITCODE
    $ErrorActionPreference = $prev
    if ($dockerCode -ne 0) { throw 'No se pudo corregir el índice de aviso_m4.' }

    Write-Step 'Reiniciando m3-api para limpiar el plan cacheado'
    $prev = $ErrorActionPreference
    $ErrorActionPreference = 'Continue'
    docker restart m3-api-1 2>&1 | Out-Null
    $ErrorActionPreference = $prev
    for ($i = 0; $i -lt 30; $i++) {
        try {
            Invoke-RestMethod 'http://localhost:8080/salud' -TimeoutSec 3 | Out-Null
            break
        } catch {
            Start-Sleep -Seconds 2
        }
    }
    'M3 API lista'
}

function Reset-Demo {
    Write-Step 'Reset: conductor DISPONIBLE y sin reserva en M4'
    $conductor = Get-ConductorToken
    $body = @{
        estado   = 'DISPONIBLE'
        latitud  = $script:InicioLat
        longitud = $script:InicioLon
    }
    $estado = Invoke-Api -Method Patch -Url "$($script:M3)/conductores/$($script:ConductorId)/estado" -Token $conductor -Body $body
    "M3: $($estado.estado)"

    $clave = ":app.modelos.cache_models.CacheResTemp:$($script:ConductorId)"
    $prev = $ErrorActionPreference
    $ErrorActionPreference = 'Continue'
    docker exec tpi-integracion-m4-redis-1 redis-cli DEL $clave 2>&1 | Out-Null
    $dockerCode = $LASTEXITCODE
    $ErrorActionPreference = $prev
    if ($dockerCode -ne 0) { Write-Warning "No se pudo borrar la reserva en M4; revisá el contenedor m4-redis." }

    Start-Sleep -Seconds 4
    $t03 = Get-ServiceToken 'grupo-03'
    $cercanos = Get-M4Cercanos $t03
    $total = @($cercanos.conductores).Count
    "M4: $total candidato(s)"
    @($cercanos.conductores) | ForEach-Object { "  $($_.conductor_id) a $($_.distancia_origen_km) km" }
}

function Crear-Solicitud {
    $cliente = Get-ClienteToken

    Write-Step 'M2 - perfil del cliente'
    try {
        $perfil = Invoke-Api -Method Get -Url "$($script:M2)/clientes/$($script:ClienteId)/estado-cuenta" -Token $cliente
        "estado=$($perfil.estado)"
    } catch {
        $status = $_.Exception.Response.StatusCode.value__
        if ($status -ne 404) { throw }
        $nuevo = @{ nombre = 'Ana'; apellido = 'Perez'; telefono = '+5493624000000' }
        $creado = Invoke-Api -Method Post -Url "$($script:M2)/clientes" -Token $cliente -Body $nuevo -Headers @{ 'Idempotency-Key' = [guid]::NewGuid().ToString() }
        "perfil creado para $($creado.clienteId)"
    }

    Write-Step 'M5 - crear solicitud'
    $cuerpo = @{
        origen_latitud  = $script:UbicacionLat
        origen_longitud = $script:UbicacionLon
        destino_latitud = -27.4600
        destino_longitud = -58.9800
        tipo_vehiculo   = 'AUTO'
    }
    $solicitud = Invoke-Api -Method Post -Url "$($script:M5)/solicitudes" -Token $cliente -Body $cuerpo -Headers @{
        'Idempotency-Key' = [guid]::NewGuid().ToString()
    }
    "solicitud_id=$($solicitud.solicitud_id) estado=$($solicitud.estado)"

    $demo = [ordered]@{
        solicitud_id = $solicitud.solicitud_id
        oferta_id    = $null
        conductor_id = $null
        viaje_id     = $null
    }
    Save-DemoState $demo

    Write-Step 'M5 - esperando la oferta de M4/M3'
    $t02 = Get-ServiceToken 'grupo-02'
    $ofertas = @()
    for ($i = 0; $i -lt 20; $i++) {
        Start-Sleep -Milliseconds 1000
        $resp = Invoke-Api -Method Get -Url "$($script:M5)/solicitudes/$($solicitud.solicitud_id)/ofertas" -Token $t02
        if ($null -eq $resp) { continue }
        if ($resp -is [array]) { $ofertas = $resp } else { $ofertas = @($resp) }
        if ($ofertas.Count -gt 0) { break }
    }

    if ($ofertas.Count -eq 0) {
        Write-Warning 'No aparecieron ofertas. Revisá: conductor DISPONIBLE, M4 /cercanos y la reserva de M4.'
        Show-Resumen
        return
    }

    $oferta = $ofertas[0]
    "oferta_id=$($oferta.oferta_id) conductor=$($oferta.conductor_id) vence=$($oferta.vence_en)"
    $demo.oferta_id = $oferta.oferta_id
    $demo.conductor_id = $oferta.conductor_id
    Save-DemoState $demo
}

function Aceptar-Oferta {
    $demo = Read-DemoState
    if (-not $demo -or -not $demo.oferta_id) { throw 'Primero ejecutá .\demo.ps1 solicitud.' }

    Write-Step 'M5 - aceptar la oferta'
    $t02 = Get-ServiceToken 'grupo-02'
    $cuerpo = @{
        solicitud_id = $demo.solicitud_id
        oferta_id    = $demo.oferta_id
        conductor_id = $demo.conductor_id
        respuesta    = 'aceptado'
    }
    $resp = Invoke-Api -Method Post -Url "$($script:M5)/ofertas/$($demo.oferta_id)/responder" -Token $t02 -Body $cuerpo
    "respuesta=$($resp | ConvertTo-Json -Compress)"

    # El frontend sincroniza M3 a OCUPADO al aceptar; el guion hace lo mismo.
    $conductor = Get-ConductorToken
    Invoke-Api -Method Patch -Url "$($script:M3)/conductores/$($script:ConductorId)/estado" -Token $conductor -Body @{
        estado = 'OCUPADO'
    } | Out-Null

    Start-Sleep -Seconds 2
    $sol = Get-M5Solicitud $t02 $demo.solicitud_id
    "M5: estado=$($sol.estado) conductor=$($sol.conductor_id)"

    # M5 crea el viaje en M6 después de asignar; puede tardar unos segundos.
    $viajeId = $null
    for ($i = 0; $i -lt 15; $i++) {
        $viajeId = Get-M5ViajeId $demo.solicitud_id
        if ($viajeId) { break }
        Start-Sleep -Milliseconds 1500
    }

    if ($viajeId) {
        $demo.viaje_id = $viajeId
        Save-DemoState $demo
        $viaje = Get-M6Viaje $conductor $viajeId
        "M6: viaje=$viajeId estado=$($viaje.json.state) requestId=$($viaje.json.requestId)"
    } else {
        Write-Warning 'M5 asignó, pero M6 todavía no devolvió el viaje. Revisá logs de m5-api y m6-api.'
    }

    $estadoM3 = Get-M3Estado $conductor
    "M3: $($estadoM3.estado)"
    Show-Resumen
}

function Nuevo-Viaje {
    Reset-Demo
    Crear-Solicitud
    $demo = Read-DemoState
    if (-not $demo -or -not $demo.oferta_id) {
        throw 'No se generó la oferta; revisá el estado antes de continuar.'
    }
    Aceptar-Oferta
}

function Completar-Viaje {
    $demo = Read-DemoState
    if (-not $demo -or -not $demo.viaje_id) { throw 'Primero ejecutá .\demo.ps1 aceptar.' }

    $conductor = Get-ConductorToken
    Write-Step 'M6 - arrived'
    $viaje = Get-M6Viaje $conductor $demo.viaje_id
    Invoke-Api -Method Post -Url "$($script:M6)/trips/$($demo.viaje_id)/arrived" -Token $conductor -Headers @{
        'Idempotency-Key' = [guid]::NewGuid().ToString()
        'If-Match'        = $viaje.etag
    } | Out-Null
    "estado=$((Get-M6Viaje $conductor $demo.viaje_id).json.state)"

    Write-Step 'M6 - start con QR simulado'
    $viaje = Get-M6Viaje $conductor $demo.viaje_id
    $qr = "demo-qr-$([guid]::NewGuid())"
    Invoke-Api -Method Post -Url "$($script:M6)/trips/$($demo.viaje_id)/start" -Token $conductor -Body @{ verificationToken = $qr } -Headers @{
        'Idempotency-Key' = [guid]::NewGuid().ToString()
        'If-Match'        = $viaje.etag
    } | Out-Null
    "estado=$((Get-M6Viaje $conductor $demo.viaje_id).json.state) qr=$qr"

    Write-Step 'M6 - complete con coordenadas finales'
    $viaje = Get-M6Viaje $conductor $demo.viaje_id
    Invoke-Api -Method Post -Url "$($script:M6)/trips/$($demo.viaje_id)/complete" -Token $conductor -Body @{
        finalLatitude  = -27.4600
        finalLongitude = -58.9800
    } -Headers @{
        'Idempotency-Key' = [guid]::NewGuid().ToString()
        'If-Match'        = $viaje.etag
    } | Out-Null
    $final = Get-M6Viaje $conductor $demo.viaje_id
    "estado=$($final.json.state) distancia=$($final.json.distanceKm) km"
    if ($final.json.closure) { "cierre=$($final.json.closure | ConvertTo-Json -Compress)" }
    Show-Resumen
}

function Cancelar-Viaje {
    $demo = Read-DemoState
    if (-not $demo -or -not $demo.viaje_id) { throw 'Primero ejecutá .\demo.ps1 aceptar.' }

    $cliente = Get-ClienteToken
    Write-Step 'M6 - cancelar desde el cliente'
    $viaje = Get-M6Viaje $cliente $demo.viaje_id
    $estadoActual = $viaje.json.state

    if ($estadoActual -eq 'COMPLETED' -or $estadoActual -eq 'CANCELLED') {
        Write-Warning "El viaje $($demo.viaje_id) ya está $estadoActual; no se puede volver a cancelar."
        Write-Host 'Para la demo de cancelación creá un viaje nuevo:' -ForegroundColor Yellow
        Write-Host '  .\demo.ps1 nuevo' -ForegroundColor Yellow
        return
    }
    if ($estadoActual -eq 'IN_PROGRESS') {
        Write-Warning 'El viaje está IN_PROGRESS: en M6 solo el operador puede cancelar un viaje en curso.'
        Write-Host 'Para la demo, cancelá antes de iniciar el viaje o usá un token de operador.' -ForegroundColor Yellow
        return
    }

    try {
        Invoke-Api -Method Post -Url "$($script:M6)/trips/$($demo.viaje_id)/cancel" -Token $cliente -Body @{
            reason = 'CHANGE_OF_PLANS'
        } -Headers @{
            'Idempotency-Key' = [guid]::NewGuid().ToString()
            'If-Match'        = $viaje.etag
        } | Out-Null
    } catch {
        $detalle = $_.ErrorDetails.Message
        if (-not $detalle) { $detalle = $_.Exception.Message }
        Write-Warning "M6 rechazó la cancelación: $detalle"
        return
    }

    $cancelado = Get-M6Viaje $cliente $demo.viaje_id
    "M6: estado=$($cancelado.json.state) canceladoPor=$($cancelado.json.cancellation.cancelledBy)"

    Write-Step 'M5 - consumidor de trip.cancelled'
    Start-Sleep -Seconds 5
    $t02 = Get-ServiceToken 'grupo-02'
    $sol = Get-M5Solicitud $t02 $demo.solicitud_id
    "M5: estado=$($sol.estado)"
}

function Mostrar-Eventos {
    Write-Step 'RabbitMQ - cola de cancelaciones de M5'
    $auth = [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes('m6:m6'))
    try {
        $queues = Invoke-RestMethod -Uri 'http://localhost:15674/api/queues' -Headers @{ Authorization = "Basic $auth" } -TimeoutSec 10
        $cola = $queues | Where-Object { $_.name -eq 'm5.g13.trip.cancelled' }
        if ($cola) {
            "cola=$($cola.name) consumidores=$($cola.consumers) mensajes=$($cola.messages) estado=$($cola.state)"
        } else {
            'La cola m5.g13.trip.cancelled no existe todavía.'
        }
    } catch {
        Write-Warning "No pude consultar RabbitMQ en http://localhost:15674: $($_.Exception.Message)"
    }

    Write-Step 'M6 - últimos eventos publicados'
    $prev = $ErrorActionPreference
    $ErrorActionPreference = 'Continue'
    $logs = docker logs --tail 40 tpi-integracion-m6-api-1 2>&1
    $ErrorActionPreference = $prev
    $logs |
        Select-String -Pattern 'EVENT (EMITTED|PUBLISHED)' |
        Select-Object -Last 8 |
        ForEach-Object { $_.Line.Trim() }

    $demo = Read-DemoState
    if ($demo -and $demo.solicitud_id) {
        Write-Step 'M5 - estado de la solicitud'
        $t02 = Get-ServiceToken 'grupo-02'
        $sol = Get-M5Solicitud $t02 $demo.solicitud_id
        "solicitud=$($demo.solicitud_id) estado=$($sol.estado)"
    }
}

function Calificar-Conductor {
    Write-Step 'M3 - ultimo viaje completado que informo M6'
    $sql = "select trip_id from evento_viaje_m6 where tipo='trip.completed' and driver_id='$($script:ConductorId)' order by procesado_en desc limit 1"
    $viajeId = "$(docker exec m3-postgres-1 psql -U m3 -d m3 -tAc $sql)".Trim()
    if (-not $viajeId) { throw 'M3 todavia no recibio ningun trip.completed. Finaliza un viaje primero.' }
    "viaje=$viajeId"

    $conductor = Get-ConductorToken
    $url = "$($script:M3)/conductores/$($script:ConductorId)"
    $antes = Invoke-Api -Method Get -Url $url -Token $conductor
    "promedio antes: $($antes.puntaje_promedio) ($($antes.cantidad_calificaciones) calificaciones)"

    Write-Step "M2 -> M3: el cliente puntua con $Puntaje (token del backend de M2, rol clientes-be)"
    $m2 = Get-ServiceToken 'grupo-01'
    try {
        Invoke-Api -Method Post -Url "$url/calificaciones" -Token $m2 -Body @{ id_viaje = $viajeId; puntaje = $Puntaje } | Out-Null
    } catch {
        Write-Warning "M3 rechazo la calificacion: $($_.ErrorDetails.Message)"
        return
    }
    $despues = Invoke-Api -Method Get -Url $url -Token $conductor
    "promedio despues: $($despues.puntaje_promedio) ($($despues.cantidad_calificaciones) calificaciones)"
}

function Show-TokenM4 {
    Write-Step 'Token para la UI de M4 (grupo-03)'
    Write-Host 'Pegalo en el campo Token de http://localhost:3002' -ForegroundColor DarkGray
    Get-ServiceToken 'grupo-03'
}

function Show-TokenM5 {
    Write-Step 'Token de servicio para M5 (grupo-02)'
    Write-Host 'Sirve para GET /ofertas y POST /ofertas/{id}/responder.' -ForegroundColor DarkGray
    Get-ServiceToken 'grupo-02'
}

function Show-TokenCliente {
    Write-Step 'Token de cliente1 (m3-desarrollo, audiencia grupo-13)'
    Get-ClienteToken
}

switch ($Accion) {
    'preparar-keycloak' { Preparar-Keycloak }
    'arreglar-esquema'  { Arreglar-Esquema }
    'reset'             { Reset-Demo }
    'solicitud'         { Crear-Solicitud }
    'aceptar'           { Aceptar-Oferta }
    'nuevo'             { Nuevo-Viaje }
    'completar'         { Completar-Viaje }
    'cancelar-viaje'    { Cancelar-Viaje }
    'estado'            { Show-Resumen }
    'eventos'           { Mostrar-Eventos }
    'token-m4'          { Show-TokenM4 }
    'token-m5'          { Show-TokenM5 }
    'token-cliente'     { Show-TokenCliente }
    'pedir'             { Reset-Demo; Crear-Solicitud }
    'calificar'         { Calificar-Conductor }
}
