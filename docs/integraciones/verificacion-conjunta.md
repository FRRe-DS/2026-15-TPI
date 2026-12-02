# Verificación conjunta de las integraciones

Este documento registra la corrida manual de los PR 5 a 9 del plan
`specs/testing-frontend-integraciones/tasks.md`. La verificación se hace contra el
entorno conjunto (M3, M4, M5 y M6), que no forma parte del CI.

> **Estado: en preparación.** La corrida real todavía no se ejecutó. Las secciones
> marcadas como «Pendiente» describen el procedimiento y lo que ya se verificó de
> forma estática o con tests; no son evidencia de una corrida.

## Entorno

| Dato | Valor |
|---|---|
| Fecha de la corrida | Pendiente |
| M3 | Local / Compose, contrato 3.0.1 |
| M4 | Pendiente de URL real |
| M5 | Pendiente de URL real |
| M6 | Pendiente de URL real |
| Keycloak compartido | `ds-2026-realm` |
| Credencial de servicio M5 | `grupo-02`, audiencia `grupo-13`, rol `SERVICIO` |

No registrar secretos en este documento. La credencial se pasa por variable de
entorno durante la corrida.

## Preparación común

```powershell
# 1. Token de servicio de M5 (client_credentials)
$kc = "http://<keycloak>:<puerto>/realms/ds-2026-realm/protocol/openid-connect/token"
$token = (Invoke-RestMethod -Method Post -Uri $kc -Body @{
  grant_type    = "client_credentials"
  client_id     = "grupo-02"
  client_secret = $env:M5_CLIENT_SECRET
}).access_token

# 2. Base de M5: con o sin /api/v1; el cliente agrega /api/v1 si falta
$m5 = "http://<host-m5>:<puerto>/api/v1"
$headers = @{ Authorization = "Bearer $token"; Accept = "application/json" }
```

## PR 5 — M5: ofertas y credencial de servicio

### T928 — M5 valida que `conductor_id` sea el destinatario

**Supuesto a confirmar**: un `conductor_id` que no es el destinatario de la oferta
no puede responderla.

**Verificado de forma estática y con tests**:

- El BFF arma el cuerpo con `conductor_id: sesion.idConductor`
  (`frontend/src/app/solicitudes/page.tsx`), no con un valor del navegador.
- `frontend/src/app/solicitudes/page.test.tsx` tiene el test
  `[T928] ignora un conductor_id ajeno del cuerpo y responde con el de la sesión`:
  pasar `id_conductor: uid(999)` en el cuerpo sigue enviando `conductor_id: uid(1)`
  a M5 y a M3.

**Corrida pendiente**:

```powershell
$oferta = "<oferta_id>"; $solicitud = "<solicitud_id>"
$destinatario = "<conductor_id destinatario>"
$ajeno = "<otro conductor_id>"

$cuerpoAjeno = @{
  solicitud_id = $solicitud; oferta_id = $oferta
  conductor_id = $ajeno; respuesta = "aceptado"
} | ConvertTo-Json

try {
  Invoke-WebRequest -Method Post -Uri "$m5/ofertas/$oferta/responder" `
    -Headers $headers -ContentType "application/json" -Body $cuerpoAjeno
} catch {
  $_.Exception.Response.StatusCode.value__   # esperado: 403 o 409
  $_.ErrorDetails.Message                    # body con codigo/motivo
}
```

| Request | Respuesta esperada | Respuesta observada | Conclusión |
|---|---|---|---|
| responder con `conductor_id` ajeno | rechazo (`403`/`409`) sin asignar | Pendiente | Pendiente |
| responder con el destinatario | `200` | Pendiente | Pendiente |

**Conclusión T928**: Pendiente de la corrida.
