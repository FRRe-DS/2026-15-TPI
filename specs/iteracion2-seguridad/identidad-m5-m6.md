# Identidad, token y audiencias entre M3, M5 y M6 (#167)

Este documento cierra la parte de Datos y Seguridad de #167 y registra qué quedó
decidido en el código, qué depende de M1/M5/M6 y qué no debe inventarse.

## Principios

- **Un solo emisor por despliegue.** El BFF acepta tokens de un único realm:
  - local: `m3` (`m3-api`, `azp=m3-api`);
  - compartido: `ds-2026-realm` (`m3-desarrollo` o el cliente confidencial que
    entregue M1).
  No se mezclan dos emisores ni se usa un `iss` distinto al del realm que emitió
  el login.
- **La cookie de sesión se verifica criptográficamente.** `verificarSesion`
  valida firma RS256 contra el JWKS del realm, `iss`, `azp` igual a
  `KEYCLOAK_CLIENT_ID`, `id_conductor` UUID y rol de conductor. `leerSesion`
  queda solo como guard de UX en el proxy.
- **`id_conductor` es el claim canónico de identidad de M3.** No se usa `sub`
  como reemplazo mientras M1/M6 no confirmen que son equivalentes.
- **Roles con allowlist explícita, sin `lower()`.** `CONDUCTOR -> conductor`,
  `OPERADOR -> operador`. `SERVICIO` no se mapea al rol local `servicio` de M3
  para que M2/M5 no hereden permisos del servicio local.

## Token que M3 presenta a M6

- **Decisión de código:** se reutiliza el token de la sesión del conductor.
  `obtenerCredencialM6` exige:
  - rol `CONDUCTOR`;
  - `id_conductor` UUID;
  - `iss` igual a `KEYCLOAK_ISSUER` (o derivado de `KEYCLOAK_PUBLIC_URL` /
    `KEYCLOAK_URL` + realm);
  - `M6_AUDIENCE` presente en `aud` o igual a `azp`.
- **Sin valor por defecto.** Mientras M6 no confirme la audiencia,
  `M6_AUDIENCE` queda vacía y la credencial falla cerrada con
  `M6_AUDIENCIA_NO_CONFIGURADA` (#163.4). No se reenvía el token de sesión sin
  control.
- **Pendiente con M1/M6:**
  - qué cliente emite el token que acepta M6;
  - `iss` y `aud`/`azp` concretos;
  - si M6 lo acepta tal cual o hace falta intercambio de token;
  - si M6 espera `DRIVER` además de `CONDUCTOR`.
- **Criterio de cierre:** un conductor del seed llama a M6 con el token acordado
  y M6 lo reconoce como `DRIVER`; M3 define `M6_AUDIENCE` y valida emisor y
  audiencia.

## Correspondencia de identidades

| M3 | M6 | Uso |
|---|---|---|
| `id_conductor` (claim) | `driverId` (cuerpo de `/trips`) | Identifica al conductor. La correlación exige igualdad exacta (case-insensitive) y falla con `VIAJE_DE_OTRO_CONDUCTOR`. |
| `sub` | — | No se usa hasta confirmar equivalencia con `id_conductor`. |

La correlación solicitud→viaje ya no confía solo en `requestId`: además exige
que `driverId` sea el `id_conductor` autenticado (#163.3).

## Credencial de servicio de M5

- Cliente de servicio: `grupo-02` (tentativo; `grupo-15` sigue siendo la
  alternativa a confirmar).
- Realm: `ds-2026-realm`.
- Rol: `SERVICIO`.
- Audiencia: `grupo-13`.
- `M5_KEYCLOAK_URL` es obligatorio y no cae a `KEYCLOAK_URL` (#163.7): el
  secreto de servicio no debe viajar al Keycloak local.
- La escritura real en M5 queda detrás de `M5_RESPUESTA_HABILITADA=true`
  (#163.11) hasta cerrar T002.
- **Pendiente:** confirmar que M5 valida al destinatario cuando el emisor es una
  cuenta de servicio y que los permisos efectivos de la credencial alcanzan para
  responder ofertas.

## Cliente del BFF y password grant

- `m3-api` es confidencial y se usa en el stack local.
- `m3-desarrollo` es público y usa ROPC: **solo para desarrollo** (#163.8). En
  producción M1 debe entregar un cliente confidencial para el BFF o migrar a
  Authorization Code + PKCE.
- `m3-front` (público, PKCE) no se usa para este login server-side.

## Variables que materializan las decisiones

| Variable | Rol |
|---|---|
| `KEYCLOAK_ISSUER` | `iss` esperado al verificar la cookie y el token de M6. |
| `KEYCLOAK_JWKS_URL` | JWKS RS256 del realm. |
| `KEYCLOAK_PUBLIC_URL` | URL pública para derivar el issuer cuando no se explicita. |
| `M6_AUDIENCE` | Audiencia/`azp` confirmada por M6. Sin valor, M6 queda bloqueado. |
| `M5_KEYCLOAK_URL` | Keycloak explícito del token de servicio. Obligatorio. |
| `M5_RESPUESTA_HABILITADA` | Gate de escritura real en M5 hasta cerrar T002. |

## Pendientes externos (bloqueantes)

1. M1/M6: token, `iss`, `aud`/`azp` y rol que M6 acepta.
2. M1/M6: equivalencia `sub` ↔ `id_conductor` ↔ `driverId`.
3. M1/M5: cliente definitivo (`grupo-15` vs `grupo-02`) y `aud=grupo-13`.
4. M5: validación del destinatario con emisor de servicio (T002).
5. M1: cliente confidencial del BFF o migración a PKCE para producción.
6. Backend M3: aceptar los roles en mayúsculas del realm compartido o definir el
   mapeo explícito sin `lower()`.
