# Contrato interno: cliente hacia M6

Puerto que usan los casos de uso para llamar a M6. Los endpoints reales (ruta, autenticación, cuerpo) **los crea M6 y todavía no están publicados**: lo que sigue es lo que M3 necesita y lo que expone a su propia lógica. Cuando M6 publique su contrato solo cambia el adaptador de `infraestructura/clientes/` (PR 5). Antes de eso el puerto se implementa con un simulado, y por defecto responde «no disponible».

Aceptar o rechazar es de M5 y M3 no lo llama; cómo se entera M3 del resultado queda pendiente con M5.

## Reglas comunes

- Llamada síncrona, plazo de **2 segundos**, **sin reintentos**.
- Códigos de M6 que M3 interpreta, hasta que haya contrato (supuesto):

| Respuesta de M6 | Resultado en M3 |
|---|---|
| `200` | éxito |
| timeout, error de red, `5xx`, cualquier otra respuesta | `M6NoDisponible` → `502 M6_NO_DISPONIBLE` |

- Un cliente sin URL configurada responde como «no disponible».
- Los clientes no loguean cuerpos con datos personales ni el token.

## `ClienteM6`

Una operación por acción del viaje. Todas reciben `id_viaje` y `id_conductor`.

```text
avisar_llegada_punto_retiro(id_viaje, id_conductor) -> None
finalizar_viaje(id_viaje, id_conductor) -> None
cancelar_viaje(id_viaje, id_conductor) -> None
calificar_cliente(id_viaje, id_conductor, puntaje) -> None
```

- Devuelven sin error con el `200` de M6; lanzan `M6NoDisponible` en cualquier falla.
- `calificar_cliente` reenvía el puntaje: M3 no lo guarda (FR-015e). El rango del puntaje se valida antes de llamar.

## Errores de dominio nuevos y su mapeo HTTP

| Excepción | HTTP | Código | Dónde |
|---|---|---|---|
| `SolicitudDuplicada` | 409 | `SOLICITUD_DUPLICADA` | oferta repetida con datos distintos |
| `CalificacionDuplicada` | 409 | `CALIFICACION_DUPLICADA` | viaje ya calificado con otro puntaje |
| `M6NoDisponible` | 502 | `M6_NO_DISPONIBLE` | falla de M6 (código nuevo del contrato 2.1.0) |

`TransicionInvalida`, `ConductorNoHabilitado`, `NoEncontrado` y `DatosInvalidos` ya existen y se reutilizan. Se agrega `502` al catálogo de `api/errores.py`. Con el retiro de `responderSolicitud` se eliminan los errores que solo usaba esa operación y que nada más usa (`SolicitudVencida`, `SolicitudYaRespondida`), después de comprobarlo.

## Configuración (variables de entorno)

| Variable | Obligatoria | Uso |
|---|---|---|
| `M6_URL` | no | URL base de M6 |
| `M6_TOKEN` | no | credencial hasta que se defina el mecanismo con cada módulo |
| `M6_TIMEOUT_SEGUNDOS` | no (2) | plazo de espera |

Se agregan a `.env.example` sin valores reales.
