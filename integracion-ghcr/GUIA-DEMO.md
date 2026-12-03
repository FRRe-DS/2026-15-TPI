# Guía de demo — integración M1 a M6

Duración sugerida: **15–20 minutos**.
Objetivo: mostrar el flujo completo de un viaje pasando por identidad (M1),
conductores (M3), disponibilidad (M4), despacho (M5) y ciclo de vida (M6), con
M2 validando la cuenta del cliente y los eventos viajando por RabbitMQ.

Todo se ejecuta desde `integracion-ghcr`, salvo los comandos de M3 que se
indican con la ruta de la raíz.

---

## Recorrido para la exposición (recomendado)

Resumen del flujo completo: [`FLUJO-PRESENTACION.md`](./FLUJO-PRESENTACION.md).

Con el stack arriba (`.\start.ps1`, y la primera vez `.\demo.ps1 preparar-keycloak`):

```powershell
.\presentacion.ps1
```

El recorrido del conductor es manual: iniciar sesión (el guion muestra usuario y
contraseña al empezar), tocar **Disponible** y quedarse en **Pedidos**. Con Enter
el guion hace llegar un pedido; después se acepta, **Registrar llegada**,
**Iniciar viaje**, **Finalizar viaje** y se califica al cliente desde la app. Con
otro Enter, M2 puntúa al conductor (por defecto 1 estrella) y al recargar
**Inicio** se ve el nuevo promedio. Se puede repetir las veces que haga falta.

- El mapa de M4 (`http://localhost:3002`) muestra a `conductor.m3` en vivo. Es
  una capa de solo lectura agregada para la demo (`m4-mapa/`): la API de M4 no
  permite consultar ubicaciones. No agregar a mano ese mismo conductor en la UI
  de M4, porque su heartbeat pisaría la posición real.
- M2 todavía no llama a M3 al puntuar: `.\demo.ps1 calificar -Puntaje 3` hace
  esa llamada con el token del backend de M2 y muestra el promedio antes y después.
- `preparar-keycloak` deja la sesión de la UI en 30 minutos (solo en el Keycloak
  local); al vencer vuelve a `/login`.

---

## 0. Antes de empezar (5 minutos)

### 0.1. Verificar que el entorno está arriba

```powershell
cd integracion-ghcr
docker compose ps
```

Deben estar `healthy` M1, M3, M4, M5, M6 y M2. El broker de eventos es
`tpi-integracion-m6-rabbitmq-1`.

Si arrancás desde cero:

```powershell
docker network create tpi-integracion   # solo si no existe
.\start.ps1
```

`start.ps1` levanta el broker de M6 y el publicador de M2. M5 consume
del **mismo** broker de M6; no hay un broker separado para M5.

Si el broker es externo, usá `-SinEventos`: configurá en `integracion-ghcr/.env`
la misma URL en `M5_RABBITMQ_URL` y `M6_RABBITMQ_URL`.

### 0.2. Preparación obligatoria

```powershell
.\demo.ps1 preparar-keycloak
.\demo.ps1 arreglar-esquema
.\demo.ps1 reset
```

Qué hace cada uno:

| Comando | Para qué |
|---|---|
| `preparar-keycloak` | Agrega `ubicacion-be` a `grupo-13`, `m5-token` a `m3-desarrollo` y la audiencia `m3-bff` al scope `m3-token`. Si Keycloak se reinicia, hay que repetirlo. También recrea `m5-api` para que tome el rol nuevo. |
| `arreglar-esquema` | Corrige el índice parcial de `aviso_m4` y reinicia `m3-api`. Es un fallback: el compose ya monta `sql_avisos_m4.py` con el `ON CONFLICT` literal. |
| `reset` | Deja al conductor `a1f3c5d7-…-0001` en `DISPONIBLE`, le borra la reserva en M4 y verifica que M4 lo vea en `/cercanos`. |

> Si la API de M3 devuelve `{"codigo":"ERROR_INTERNO"}` al cambiar el estado,
> falta correr `.\demo.ps1 arreglar-esquema`.

### 0.3. Pestañas para tener abiertas

| Pestaña | URL |
|---|---|
| UI de M3 | `http://localhost:3000` |
| UI de M4 | `http://localhost:3002` |
| RabbitMQ (opcional) | `http://localhost:15674` (usuario `m6`, clave `m6`) |
| Keycloak (opcional) | `http://localhost:8082` |

---

## 1. Mapa rápido de la demo

| Módulo | Rol en la demo | URL |
|---|---|---|
| M1 | Keycloak compartido; emite todos los tokens | `http://localhost:8082` |
| M3 | Conductores, estado, ofertas y outbox a M4 | `http://localhost:8080` |
| M4 | Disponibilidad, ubicación y reserva temporal | `http://localhost:8004` |
| M5 | Solicitud, búsqueda y despacho; crea el viaje en M6 | `http://localhost:8005` |
| M6 | Ciclo de vida del viaje y eventos | `http://localhost:3006` |
| M2 | Perfil y estado de cuenta del cliente | `http://localhost:8002` |

Credenciales de desarrollo:

| Usuario | Clave | Uso |
|---|---|---|
| `conductor.m3` | `conductor_pass` | UI de M3 y ciclo M6 |
| `operador.m3` | `operador_pass` | Lecturas de operador en M3 |
| `cliente1` | `cliente1-contrasena-de-desarrollo` | Crear solicitudes en M5 |

---

## 2. Guion de la demo

### 2.1. M1 — una sola identidad (1 min)

Mostrá el documento de descubrimiento:

```powershell
Invoke-RestMethod http://localhost:8082/realms/ds-2026-realm/.well-known/openid-configuration |
    Select-Object issuer, authorization_endpoint, token_endpoint
```

Frase para decir:

> “Todos los módulos validan contra el mismo realm. M3 no tiene un Keycloak
> propio para la demo: usa el realm compartido `ds-2026-realm`.”

Opcional: abrí `http://localhost:8082` y mostrá los clientes `grupo-03`,
`grupo-13`, `grupo-15` y los usuarios `conductor.m3`, `cliente1`.

### 2.2. M3 + M4 — estado, ubicación y disponibilidad (4 min)

1. Abrí `http://localhost:3000`.
2. Iniciá sesión con `conductor.m3` / `conductor_pass`.
3. Mostrá la pestaña **Estado**: debe decir `DISPONIBLE`.
4. Mostrá la pestaña **Ubicación**: las coordenadas se mueven cada 5 segundos
   por la simulación de M3.
5. Generá un token para la UI de M4:

   ```powershell
   .\demo.ps1 token-m4
   ```

6. Abrí `http://localhost:3002`, pegá el token en el campo **Token** y ejecutá
   `/conductores/cercanos` con origen `-27.4511, -58.9867` y tipo `AUTO`.
7. Debe aparecer `a1f3c5d7-2b4e-4f60-8a91-3c5e7d9f0001`.

Qué explicar:

> “M3 guarda el estado y la ubicación. Cada cambio deja un aviso en la outbox
> `aviso_m4`; un hilo interno de M3 lo envía a M4. M4 mantiene su propia
> proyección en Redis y la usa para buscar candidatos.”

Verificación rápida:

```powershell
.\demo.ps1 estado
```

La salida debe mostrar M3 `DISPONIBLE` y M4 con 1 candidato.

### 2.3. M5 — solicitud y oferta (4 min)

Ejecutá:

```powershell
.\demo.ps1 solicitud
```

El comando:

1. Verifica el perfil de `cliente1` en M2 (`ACTIVO`).
2. Crea una solicitud en M5.
3. Espera a que M5 consulte M4, reserve al conductor y envíe la oferta a M3.
4. Imprime `solicitud_id`, `oferta_id` y `vence_en`.

En la UI de M3, andá a **Solicitudes**: el conductor debe ver la oferta.

Qué explicar:

> “M5 valida la cuenta en M2, pide candidatos a M4, reserva al conductor por 10
> minutos y publica el lote de ofertas en M3. La oferta vence en 30 segundos.”

Si querés mostrar la oferta por API:

```powershell
.\demo.ps1 token-m5
# y usarlo contra GET /api/v1/solicitudes/{solicitud_id}/ofertas
```

### 2.4. Aceptar la oferta y crear el viaje (4 min)

Desde la UI de M3, aceptá la oferta en **Solicitudes**.
O por consola:

```powershell
.\demo.ps1 aceptar
```

> El override de integración deja `M5_RESPUESTA_HABILITADA=true` para que la UI
> pueda aceptar/rechazar ofertas, y `M6_INICIO_SIN_QR=true` para iniciar el
> viaje sin escanear un QR. Si ves “La conexión con el servicio de ofertas
> todavía no está autorizada”, recreá el frontend con el override.

El comando:

1. Responde la oferta en M5 como servicio (`grupo-02`).
2. Pasa el conductor a `OCUPADO` en M3 (lo mismo que hace el frontend).
3. Espera a que M5 lea el vehículo activo en M3 y cree el viaje en M6.
4. Imprime el `viaje_id` y verifica que `requestId` = `solicitud_id`.

Verificación:

```powershell
.\demo.ps1 estado
```

Debe mostrar:

- M3: `OCUPADO`.
- M4: 0 candidatos (el conductor está ocupado y reservado).
- M6: viaje en `PENDING_ARRIVAL`, con `requestId` igual al `solicitud_id`.

Frase para decir:

> “La correlación oferta → viaje es por `requestId`, no por el `tripId` que
> devuelve M5. M6 guarda el mismo `solicitud_id` que M3.”

### 2.5. M6 — ciclo de vida (3 min)

**Opción A: completar el viaje.**

```powershell
.\demo.ps1 completar
```

Hace `arrived` → `start` con un QR simulado → `complete` con coordenadas
finales. La salida muestra estado `COMPLETED` y la distancia calculada
(aproximadamente 1.5 km).

> En la UI, **Actualizar estado** solo vuelve a consultar M6: no avanza el
> viaje ni navega a otra pantalla. Para iniciar/finalizar desde la UI usá
> **Finalizar viaje**. El override habilita `M6_INICIO_SIN_QR=true` y
> `PERMITIR_DEMO=true` para que ese botón aparezca con el contenedor en
> `NODE_ENV=production`.

> M8 no está en este entorno: M6 usa su simulación local de QR. El token se
> consume una sola vez, igual que en el flujo real.

**Opción B: cancelar y mostrar el evento.**

```powershell
.\demo.ps1 cancelar-viaje
.\demo.ps1 eventos
```

M6 publica `trip.cancelled`; el consumidor de M5 marca la solicitud como
`cancelada`.

Después de completar o cancelar, el conductor queda `OCUPADO`. Para la próxima
demo:

```powershell
.\demo.ps1 nuevo
```

`nuevo` hace `reset` + `solicitud` + `aceptar` en un solo paso y deja un viaje
fresco en `PENDING_ARRIVAL`. Si solo querés liberar al conductor:

```powershell
.\demo.ps1 reset
```

> Si intentás cancelar un viaje que ya está `COMPLETED` o `CANCELLED`, M6
> responde `409`. El guion ahora lo detecta y te sugiere `.\demo.ps1 nuevo`.
> Un viaje `IN_PROGRESS` solo lo puede cancelar el operador.

### 2.6. Eventos — M6 → RabbitMQ → M5 (2 min)

```powershell
.\demo.ps1 eventos
```

La salida muestra:

- cola `m5.g13.trip.cancelled` con **1 consumidor**;
- últimos eventos `EVENT PUBLISHED` de M6;
- estado de la solicitud en M5.

En `http://localhost:15674` (usuario `m6`, clave `m6`) podés mostrar:

- exchange `m6.events` (topic);
- cola `m5.g13.trip.cancelled`;
- mensajes publicados/consumidos.

Frase para decir:

> “No hay Celery ni worker aparte. M6 publica desde su outbox dentro del mismo
> proceso y M5 consume en un hilo del proceso. El broker es el único servicio
> externo de mensajería.”

### 2.7. M2 — cuenta del cliente (1 min)

El paso `solicitud` ya valida M2. Para mostrarlo aparte:

```powershell
.\demo.ps1 token-cliente
```

Con ese token:

```powershell
$t = "<token>"
Invoke-RestMethod `
  "http://localhost:8002/api/v1/clientes/c1e00000-0000-4000-8000-000000000001/estado-cuenta" `
  -Headers @{ Authorization = "Bearer $t" }
```

Debe devolver `estado: "ACTIVO"`. Si el cliente no tiene perfil, M5 rechaza la
solicitud con `422 Cliente inexistente`.

### 2.8. Otras pantallas y el mapa de M4

No hay una “segunda versión” de la demo: el guion de arriba es el flujo de
integración. Además de las pantallas que ya usamos, hay herramientas de apoyo:

| Pantalla | URL | Para qué sirve |
|---|---|---|
| M3 — Conductores | `http://localhost:3000/conductores` | Vista de operador. Con el login de conductor devuelve `403`; se usa con un token de operador. |
| M3 — Diseño | `http://localhost:3000/diseno` | Muestra el sistema de diseño/componentes; no es parte del flujo. |
| M6 — Panel | `http://localhost:3006` | Panel visual de persistencia de viajes. |
| M6 — Swagger | `http://localhost:3006/docs` | Contrato y pruebas de la API de M6. |
| M5 — Swagger | `http://localhost:8005/docs` | Contrato y pruebas de M5. |
| M2 — Swagger | `http://localhost:8002/docs` | Contrato y pruebas de M2. |
| M3 — Swagger | `http://localhost:8080/docs` | Contrato y pruebas de M3. |
| Keycloak | `http://localhost:8082` | Usuarios, clientes y roles del realm compartido. |
| RabbitMQ | `http://localhost:15674` | Exchange `m6.events` y cola `m5.g13.trip.cancelled`. |

**El mapa de M4.** La UI de M4 tiene un “Mapa compartido” con OpenStreetMap y
cuatro pestañas: Conductores y Estado, Cercanos y Reservas, Rutas y Direcciones
y Salud y Logs.

Es un **simulador**: los pines del mapa son conductores que agregás en la
pestaña “Conductores y Estado” y viven en el navegador. El mapa no carga
automáticamente al conductor real de M3. Para mostrar el mapa:

1. Abrí `http://localhost:3002` y pegá el token de `.\demo.ps1 token-m4`.
2. En “Conductores y Estado”, agregá un conductor simulado (podés usar el UUID
   sugerido) y arrastrá el pin en el mapa.
3. Marcá el conductor como **Disponible**; la UI envía `PUT /ubicacion` y
   `PUT /estado-operativo` a M4.
4. En “Cercanos y Reservas”, elegí un origen en el mapa y buscá; el conductor
   simulado aparece en el resultado.

El conductor real (`a1f3c5d7-…-0001`) se ve en **Cercanos y Reservas** como
resultado (ID y distancia), y sus coordenadas exactas se ven en la pantalla
**Ubicación** de M3. Esa pantalla dice explícitamente “Sin mapa”.

> El mapa necesita internet para descargar los tiles de OpenStreetMap. Si la
> demo se hace sin red, los pines y el panel siguen funcionando sobre un fondo
> vacío.

> Para la reserva manual desde la UI de M4, el contrato pide un token con
> `solicitud-be` (`grupo-04`); el token de `grupo-03` alcanza para mapa,
> ubicación, estado y cercanos. En el flujo integrado la reserva la hace M5.

---

## 3. Cierre sugerido (1 min)

- M3 usa la imagen publicada `ghcr.io/frre-ds/conductores-grupo15:sha-c8c3169`
  para API, migraciones y seed.
- El frontend de M3 sigue construyéndose localmente.
- El PR de integración es
  [FRRe-DS/2026-15-TPI#196](https://github.com/FRRe-DS/2026-15-TPI/pull/196).
- Los avisos a M4, la simulación y los eventos se pueden prender/apagar por
  variables de entorno; están documentados en el `README.md`.

---

## 4. Problemas frecuentes y solución

| Síntoma | Causa | Solución |
|---|---|---|
| La UI vuelve a `/login` después de poner las credenciales | `KEYCLOAK_PUBLIC_URL` quedó en `8081` y la cookie se verifica contra el emisor equivocado | Recrear `frontend` con el override; debe quedar `KEYCLOAK_PUBLIC_URL=http://localhost:8082` |
| La UI dice “La conexión con el servicio de ofertas todavía no está autorizada” | `M5_RESPUESTA_HABILITADA=false` | Recrear `frontend` con el override; debe quedar `true` |
| Solo aparece “Actualizar estado” y no “Finalizar viaje” | Falta `PERMITIR_DEMO=true` porque el contenedor corre en `production` | Recrear `frontend` con el override |
| M5 responde `401 Token inválido` con token de `cliente1` | El token no lleva `aud: grupo-13` | `.\demo.ps1 preparar-keycloak` y volver a pedir el token |
| `/viaje` dice “La sesión no está autorizada para el servicio de viajes” | El token de sesión no lleva `aud: m3-bff` | `.\demo.ps1 preparar-keycloak` y volver a iniciar sesión |
| M3 responde `403 SIN_PERMISOS` a M5 en `/estado` | Falta `ubicacion-be` en `grupo-13` | `.\demo.ps1 preparar-keycloak` (recrea M5) |
| M4 responde `422` al reservar | M5 está apuntando a M4 directo y manda `Idempotency-Key` | Verificá `m4-proxy` y `M4_URL=http://m4-proxy:8080`; recreá `m5-api` |
| No aparecen ofertas | M4 no ve al conductor, está reservado o no está `DISPONIBLE` | `.\demo.ps1 reset` |
| `cancelar-viaje` responde `409` | El viaje ya está `COMPLETED`/`CANCELLED`, o está `IN_PROGRESS` | `.\demo.ps1 nuevo` crea otro viaje; un viaje en curso solo lo cancela el operador |
| M3 responde `ERROR_INTERNO` al cambiar estado | Índice de `aviso_m4` incompatible con el `ON CONFLICT` | `.\demo.ps1 arreglar-esquema` |
| Los eventos no llegan a M5 | M5 y M6 apuntan a brokers distintos | Usá la misma URL en `M5_RABBITMQ_URL` y `M6_RABBITMQ_URL` |
| La UI de M3 da `403` en **Conductores** | Esa vista es de operador; el login es de conductor | Usá **Estado**, **Solicitudes**, **Viaje** y **Ubicación** |
| Keycloak se reinició y fallan los roles | El realm se reimporta y pierde los ajustes manuales | `.\demo.ps1 preparar-keycloak` |

Comandos útiles:

```powershell
# Estado resumido
.\demo.ps1 estado

# Ver cola, eventos y estado de M5
.\demo.ps1 eventos

# Logs
docker logs -f tpi-integracion-m5-api-1
docker logs -f tpi-integracion-m6-api-1
docker logs -f m3-api-1
```

---

## 5. Anexo — puertos y clientes

| Servicio | Puerto host | Cliente / rol |
|---|---|---|
| M1 Keycloak | `8082` | `grupo-03` (`ubicacion-be`), `grupo-13` (`solicitud-be`), `grupo-15` (`conductores-be`), `grupo-02` (`SERVICIO`) |
| M3 API | `8080` | `grupo-15` para llamadas salientes a M4 |
| M3 frontend | `3000` | `m3-desarrollo` (login de usuario) |
| M4 API | `8004` | `grupo-03` |
| M4 frontend | `3002` | token pegado a mano |
| M4 proxy | `8006` | adaptador `Idempotency-Key` → `idempotencyKey` |
| M5 API | `8005` | `grupo-13` saliente; `grupo-02` para responder ofertas |
| M6 API | `3006` | `grupo-12` / tokens de conductor |
| M2 API | `8002` | `grupo-01` / `grupo-17` |
| RabbitMQ M6 | `15674` | `m6` / `m6` |

No pongas secretos en las diapositivas. Los tokens de `demo.ps1` son de
desarrollo y duran pocos minutos.
