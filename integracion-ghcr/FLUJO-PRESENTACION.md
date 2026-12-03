# Flujo de la presentación: `start.ps1` y `presentacion.ps1`

Dos pasos: `start.ps1` levanta todos los módulos y `presentacion.ps1` acompaña un
recorrido **manual** del conductor, disparando solo lo que hacen otros módulos.
Para el detalle de cada integración, ver [`GUIA-DEMO.md`](./GUIA-DEMO.md).

## 1. Requisitos (una sola vez)

- Docker Desktop en marcha.
- `.env` en la **raíz** del repo (el de M3) con los interruptores de integración
  listados al final de `integracion-ghcr/.env.example`.
- `integracion-ghcr/.env`: copiar `.env.example` y completar los secretos.

Si PowerShell bloquea los scripts, habilitarlos solo para esa terminal:

```powershell
Set-ExecutionPolicy -Scope Process -ExecutionPolicy Bypass
```

Todos los comandos se ejecutan desde `integracion-ghcr`.

## 2. Levantar los módulos: `start.ps1`

```powershell
.\start.ps1
```

Hace, en orden:

1. Crea la red `tpi-integracion` si no existe.
2. Levanta el Keycloak de M1 y espera a que responda.
3. Reconstruye el frontend de M3 y levanta M3 (backend con la imagen de GHCR).
4. Levanta M2, M4, M5, M6 y el broker de eventos.

| Opción | Efecto |
|---|---|
| `-BuildM3` | Construye también el backend de M3 en lugar de usar GHCR. |
| `-SinEventos` | No levanta RabbitMQ: M3 no se entera de los viajes de M6. |

La primera vez, y cada vez que se recrea Keycloak o la base de M3:

```powershell
.\demo.ps1 preparar-keycloak
```

```powershell
.\demo.ps1 arreglar-esquema
```

`preparar-keycloak` ajusta roles y audiencias del realm local y deja la sesión de
la app del conductor en 30 minutos.

| Servicio | Dirección |
|---|---|
| App del conductor (M3) | `http://localhost:3000` |
| API de M3 | `http://localhost:8080/salud` |
| Mapa de M4 | `http://localhost:3002` |
| Keycloak de M1 | `http://localhost:8082` |

> `start.ps1` vuelve a ejecutar la carga inicial de M3, que restablece el estado y
> la ubicación del conductor. No correrlo en medio de una demostración.

## 3. El recorrido: `presentacion.ps1`

```powershell
.\presentacion.ps1
```

Al empezar muestra la dirección de la app, el usuario y la contraseña del
conductor de prueba.

| # | Quién | Acción |
|---|---|---|
| 1 | Conductor (app) | Iniciar sesión, tocar **Disponible** y quedarse en pedidos (`/solicitudes`). |
| 2 | Consola | **Enter**: el cliente pide un viaje (M2 → M5 → M4 → M3). |
| 3 | Conductor (app) | **Aceptar** la oferta antes de 30 segundos. |
| 4 | Conductor (app) | **Registrar llegada** → **Iniciar viaje** → **Finalizar viaje**. |
| 5 | Conductor (app) | Calificar al cliente. |
| 6 | Consola | **Enter** y elegir las estrellas: M2 califica al conductor (M2 → M3). |
| 7 | Conductor (app) | Recargar la pantalla de estado (`/estado`): cambió el promedio. |

Opciones en la consola:

| Tecla | Efecto |
|---|---|
| `Enter` | Avanza al siguiente paso. |
| `r` | La oferta venció: pedir otra. |
| `p` | Solo puntuar el último viaje terminado. |
| `s` | Saltear la puntuación. |
| `q` | Salir. |

`.\presentacion.ps1 -Puntaje 2` cambia las estrellas que se ofrecen por defecto
(1, para que se note la baja del promedio). Antes de pedir un viaje el guion
verifica que el conductor esté disponible y, antes de puntuar, que M3 haya
recibido el fin de ese viaje.

## 4. Qué mostrar de cada integración

- **M1:** la misma identidad sirve en todos los módulos.
- **M4:** el mapa (`http://localhost:3002`) muestra al conductor moviéndose. Esa
  capa es de solo lectura y propia de la demo (`m4-mapa/`). No agregar a mano el
  mismo conductor en la interfaz de M4.
- **M5 y M6:** la oferta llega a la app; al aceptarla se crea el viaje y M3 recibe
  sus eventos.
- **M2:** M2 todavía no llama solo a M3; el guion hace esa llamada con el token del
  backend de M2.

## 5. Si algo falla

| Síntoma | Qué hacer |
|---|---|
| No aparece la oferta | Revisar que el conductor esté disponible y volver a pedir con `r`. |
| La app vuelve a `/login` | La sesión venció: ingresar de nuevo. |
| El conductor quedó ocupado | Finalizar el viaje desde la pantalla de viaje. |
| Un módulo no responde | `docker compose ps` y `docker compose logs <servicio>`. |

## 6. Apagar

```powershell
.\stop.ps1
```

Con `-Volumes` además borra los datos.
