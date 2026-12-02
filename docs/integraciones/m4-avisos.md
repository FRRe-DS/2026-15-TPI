# Avisos de M3 a M4

M4 (Disponibilidad y Despacho) guarda una proyección del estado operativo y de la ubicación de cada conductor. M3 la mantiene al día con dos avisos, **solo cuando algo cambia**:

| Cuándo | Qué envía M3 | A qué ruta de M4 |
|---|---|---|
| El conductor cambia de estado (`PATCH /conductores/{id}/estado`) | `connected`, `available`, `event_id` y `timestamp_evento` | `PUT /api/v1/conductores/{id}/estado-operativo` |
| Se fija la ubicación del conductor (coordenadas en el mismo `PATCH`, o al salir de `DESCONECTADO` sin coordenadas: la simulada, o la última con la fecha renovada) | `latitud`, `longitud` y `timestamp_ubicacion` | `PUT /api/v1/conductores/{id}/ubicacion` |

Contrato de M4: `openapi.yml` 1.0.0 del repo `FRRe-DS/2026-03-TPI`. M4 pide `event_id` y `timestamp_evento` como opcionales «hasta que M3 confirme que los enviará»: M3 **los envía siempre**, para que M4 deduplique reintentos y descarte eventos fuera de orden. La ubicación no admite `event_id` (`additionalProperties: false`); M4 la ordena por su timestamp.

## Qué significa cada estado de M3 para M4

| Estado de M3 | `connected` | `available` |
|---|---|---|
| `DESCONECTADO` | `false` | `false` |
| `CONECTADO` | `true` | `false` |
| `DISPONIBLE` | `true` | `true` |
| `OCUPADO` | `true` | `false` |

Al pasar a `DESCONECTADO` solo se avisa el estado: no se manda ubicación.

## Cómo se garantiza la entrega (outbox)

El aviso se guarda en la tabla `aviso_m4` **dentro de la misma transacción** que el cambio. Si el cambio falla no hay aviso; si se confirma, el aviso queda pendiente aunque M4 esté caído. Un hilo de la API (`avisos-m4`) lo envía después.

- **Un pendiente por conductor y tipo.** Cada PUT reemplaza el estado completo, así que si M4 está caído y el conductor cambia varias veces, solo se envía el último. El aviso nuevo toma un `event_id` nuevo y reinicia los reintentos.
- **Reintentos.** Ante una falla pasajera se reintenta a los 2, 4, 8, 16 y 32 segundos. Un sexto fallo deja el aviso en `FALLIDO`.
- **Varias instancias.** Cada una reserva los avisos que toma (`FOR UPDATE SKIP LOCKED` y una reserva que cubre el peor caso del lote: `20 × 4 × M4_TIMEOUT_SEGUNDOS + 10 s`, con un mínimo de 60 s), así que no se envían dos veces. Si una instancia se cae, la reserva vence y otra los retoma. Si aun así un lote supera la reserva, otra instancia puede reenviar un aviso: M4 lo tolera porque repite el mismo `event_id` (estado) o el mismo timestamp (ubicación).
- **Orden.** En un mismo instante el estado operativo sale antes que la ubicación. Si un envío viejo llegara después de uno nuevo, M4 lo rechaza con `409` por su timestamp y M3 lo da por descartado.

### Qué hace M3 con cada respuesta

| Respuesta de M4 | Resultado del aviso |
|---|---|
| `200`, `201` | `ENVIADO` |
| `409` | `DESCARTADO`: M4 ya tiene un dato igual o más nuevo |
| `401` | Renueva el token y repite una vez; si vuelve a fallar, reintenta |
| `408`, `429`, `5xx`, timeout, conexión rechazada, M1 sin token | Reintenta |
| `404` en la ubicación | Reintenta y **reencola el estado operativo actual** del conductor: M4 no lo conoce (se reinició, o el aviso de estado se agotó) y lo exige antes de aceptar una ubicación |
| `400`, `403`, `404` (estado), `422` | `FALLIDO` sin reintentar |

### Retención

Un trabajador purga el outbox cada 5 minutos: borra los avisos que ya no están pendientes, los de estado operativo con más de 7 días y los de ubicación con más de 10 minutos. Los pendientes no se tocan. Cada tipo tiene una sola ventana para todos sus estados, así se borra primero lo más viejo y el reencolado de abajo nunca ve un `FALLIDO` viejo como si fuera el último. Sin purga, el movimiento simulado dejaría una fila por conductor cada pocos segundos.

### Al apagar

Al detener la API el trabajador corta el lote en curso entre un aviso y otro: los que faltan quedan reservados, sin sumar un intento, y los retoma otra instancia cuando vence la reserva. Si un envío sigue en curso pasados 10 s, el cliente HTTP no se cierra a la fuerza.

## Configuración

La integración está **apagada** mientras `M4_BASE_URL` esté vacía. Al completarla hacen falta también las tres de M1.

| Variable | Qué es |
|---|---|
| `M4_BASE_URL` | URL base de M4, por ejemplo `http://m4:8080` |
| `M1_TOKEN_URL` | `<keycloak>/realms/ds-2026-realm/protocol/openid-connect/token` |
| `M1_CLIENT_ID` | Cliente de M3 en el realm (`grupo-15`) |
| `M1_CLIENT_SECRET` | Secreto de ese cliente |
| `M4_TIMEOUT_SEGUNDOS` | Timeout de cada llamada. Por defecto 5 |
| `M4_INTERVALO_SEGUNDOS` | Espera del hilo cuando no hay nada para enviar. Por defecto 1 |

M3 pide el token con `client_credentials` y lo reutiliza hasta 30 s antes de que venza. M4 acepta el rol `conductores-be` (el de `grupo-15`) o `ubicacion-be`.

## Ver y reencolar avisos

Avisos que no se pudieron entregar:

```sql
SELECT id_conductor, tipo, intentos, ultimo_error, ocurrido_en
FROM aviso_m4
WHERE estado = 'FALLIDO'
ORDER BY ocurrido_en DESC;
```

Cuando M4 vuelve a estar disponible, para reencolar el `FALLIDO` de cada conductor y tipo **solo si es el aviso más reciente** (si después hubo uno pendiente, enviado o descartado, no lo toca: reenviaría un dato viejo):

```sql
UPDATE aviso_m4
SET estado = 'PENDIENTE', intentos = 0, proximo_intento = now(), reservado_hasta = NULL,
    ultimo_error = NULL, id_evento = gen_random_uuid(), fecha_act = now()
WHERE id_aviso IN (
    SELECT id_aviso FROM (
        SELECT DISTINCT ON (id_conductor, tipo) id_aviso, estado
        FROM aviso_m4
        ORDER BY id_conductor, tipo, ocurrido_en DESC, fecha_alta DESC
    ) AS ultimo
    WHERE ultimo.estado = 'FALLIDO'
);
```

Cada fallo pasajero y cada rechazo quedan además en el log de la API, con el conductor, el tipo, el veredicto y los intentos. Un aviso `FALLIDO` no se reintenta solo: el próximo cambio del conductor crea un aviso nuevo.

## Puntos a confirmar con M4

- **TTL de 30 s de la ubicación.** M4 descarta una ubicación 30 segundos después de aceptarla y la excluye de las búsquedas. M3 solo la envía cuando cambia; si la app del conductor no la actualiza al menos cada 30 s, M4 dejará de verla. Hay que acordar con M4 si M3 debe reenviarla periódicamente.
- **`event_id` repetido.** El contrato de M4 dice que repetir el mismo `event_id` con el mismo cuerpo no reaplica el cambio. M3 trata cualquier `409` como «M4 ya lo tiene».
- **URL del entorno conjunto** y confirmación de que `grupo-15` (`conductores-be`) es la identidad que M4 espera.
