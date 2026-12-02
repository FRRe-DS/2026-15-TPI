# Identidad, token y audiencias entre M3, M5 y M6 (#167)

Este documento cierra la parte de Datos y Seguridad de #167 y registra qué quedó
decidido con M1, qué implementa M3 y qué sigue dependiendo de una validación
real contra M5/M6.

## Decisiones cerradas

- **Un solo emisor por despliegue.** El BFF acepta tokens de un único realm:
  - local: `m3`, cliente `m3-api` (`azp=m3-api`);
  - compartido: `ds-2026-realm`, cliente confidencial `m3-bff`
    (`azp=m3-bff`).
  No se mezclan dos emisores ni se usa un `iss` distinto al del realm que emitió
  el login. `m3-desarrollo` queda como cliente público histórico y no se usa en
  la configuración nueva.
- **La cookie de sesión se verifica criptográficamente.** `verificarSesion`
  valida firma RS256 contra el JWKS del realm, `iss`, `azp` igual a
  `KEYCLOAK_CLIENT_ID`, `id_conductor` UUID y rol de conductor. `leerSesion`
  queda solo como guard de UX en el proxy.
- **`id_conductor` es el claim canónico de identidad de M3.** M1 confirmó que
  `conductor.m3` emite `sub == id_conductor`; el código mantiene el claim
  explícito para no depender de esa equivalencia en otros usuarios.
- **Roles con allowlist explícita, sin `lower()`.** `CONDUCTOR -> conductor`,
  `OPERADOR -> operador`. `SERVICIO` no se mapea al rol local `servicio` de M3
  para que M2/M5 no hereden permisos del servicio local. El realm local `m3`
  conserva `operador`, `conductor` y `servicio` en minúscula.

## Token que M3 presenta a M6

- **Decisión de código:** se reutiliza el token de la sesión del conductor.
  `obtenerCredencialM6` exige:
  - rol `CONDUCTOR`;
  - `id_conductor` UUID;
  - `iss` igual a `KEYCLOAK_ISSUER` (o derivado de `KEYCLOAK_PUBLIC_URL` /
    `KEYCLOAK_URL` + realm);
  - `M6_AUDIENCE=m3-bff` presente en `aud` o igual a `azp`.
- **Valor confirmado:** M1/M6 acordaron `m3-bff` como audiencia/`azp` del token
  del conductor. La variable queda en `m3-bff`; si falta, la credencial falla
  cerrada con `M6_AUDIENCIA_NO_CONFIGURADA` (#163.4).
- **Pendiente de validación real:** que M6 acepte el JWT tal cual, que el flujo
  de viaje obtenga el `tripId` autorizado (T003) y que exista el flujo UI de
  `verificationToken`/finalización (T005). No se inventan esos pasos.

## Correspondencia de identidades

| M3 | M6 | Uso |
|---|---|---|
| `id_conductor` (claim) | `driverId` (cuerpo de `/trips`) | Identifica al conductor. La correlación exige igualdad exacta (case-insensitive) y falla con `VIAJE_DE_OTRO_CONDUCTOR`. |
| `sub` | — | M1 confirmó `sub == id_conductor` para `conductor.m3`; el código sigue usando `id_conductor` como claim explícito. |

La correlación solicitud→viaje ya no confía solo en `requestId`: además exige
que `driverId` sea el `id_conductor` autenticado (#163.3).

## Credencial de servicio de M5

- Cliente de servicio: `grupo-15` (identidad de este repositorio en el realm de
  M1; reemplaza al tentativo `grupo-02`).
- Realm: `ds-2026-realm`.
- Rol: `SERVICIO`.
- Audiencia: `grupo-13`.
- `M5_KEYCLOAK_URL` es obligatorio y no cae a `KEYCLOAK_URL` (#163.7): el
  secreto de servicio no debe viajar al Keycloak local.
- La escritura real en M5 queda detrás de `M5_RESPUESTA_HABILITADA=true`
  (#163.11) hasta cerrar T002.
- **Pendiente:** confirmar contra M5 real que la credencial de servicio alcanza
  para responder ofertas y que M5 valida al destinatario antes de correlacionar
  el viaje.

## Cliente del BFF y password grant

- `m3-api` es confidencial y se usa en el stack local.
- `m3-bff` es confidencial, con password grant, y es el cliente del BFF contra
  el realm compartido de M1 (imagen `sha-8961ea2` o posterior).
- `m3-front` (público, PKCE) no se usa para este login server-side.
- `m3-desarrollo` es el cliente público histórico; no debe configurarse en la
  integración nueva.

## Variables que materializan las decisiones

| Variable | Rol |
|---|---|
| `KEYCLOAK_ISSUER` | `iss` esperado al verificar la cookie y el token de M6. |
| `KEYCLOAK_JWKS_URL` | JWKS RS256 del realm. |
| `KEYCLOAK_PUBLIC_URL` | URL pública para derivar el issuer cuando no se explicita. |
| `KEYCLOAK_CLIENT_ID` | `m3-api` en local; `m3-bff` en el realm compartido. |
| `KEYCLOAK_CLIENT_SECRET` | Secreto del cliente confidencial del BFF. |
| `M6_AUDIENCE` | `m3-bff` confirmado por M1/M6. |
| `M5_KEYCLOAK_URL` | Keycloak explícito del token de servicio. Obligatorio. |
| `M5_CLIENT_ID` | `grupo-15` para la cuenta de servicio de M5. |
| `M5_AUDIENCE` | `grupo-13`, audiencia exigida por M5. |
| `M5_RESPUESTA_HABILITADA` | Gate de escritura real en M5 hasta cerrar T002. |

## Registro de cambios

| Cambio | Decisión | Evidencia |
|---|---|---|
| Identidad de `conductor.m3` | M1 alineó `sub` e `id_conductor` al UUID `a1f3c5d7-2b4e-4f60-8a91-3c5e7d9f0001`. | PR M1 #9, commit `8961ea2`. |
| Cliente del BFF | M1 agregó `m3-bff` confidencial con password grant y scopes `m3-token`/`basic`. | PR M1 #9. |
| Token de M6 | Se reutiliza el token de sesión y se exige `iss`, `CONDUCTOR`, `id_conductor` y `M6_AUDIENCE=m3-bff`. | `frontend/src/lib/credencialM6.ts` y tests. |
| Credencial de M5 | Se adopta `grupo-15` con rol `SERVICIO` y `aud=grupo-13`; `M5_KEYCLOAK_URL` sigue obligatorio. | `.env.example`, Compose y `credencialM5.ts`. |
| Roles compartidos | `CONDUCTOR`/`OPERADOR` se normalizan; `SERVICIO` no se mapea al servicio local. | `backend/app/api/seguridad.py` y `test_roles_realm_m1.py`. |
| Imagen de M1 | La integración debe usar un tag inmutable; la referencia de #167 es `ghcr.io/lucasbarbagallo/2026-tpi-m1/keycloak:sha-8961ea2`. | Workflow de imagen de M1. |

## Pendientes externos (bloqueantes)

1. M6: validar con un JWT real que acepta `m3-bff`, `CONDUCTOR` e
   `id_conductor`; cerrar T001/T003/T005.
2. M5: validar la credencial `grupo-15` y la autorización del destinatario
   (T002); recién entonces habilitar `M5_RESPUESTA_HABILITADA=true`.
3. M1: publicar la imagen `sha-8961ea2` para el smoke de integración (el
   workflow admite `workflow_dispatch`).
4. Smoke conjunto M3→M5/M6 con el realm compartido y el seed cargado.
