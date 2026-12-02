# Movimiento de la ubicación simulada

M3 no recibe la posición real del conductor: la simula. Al salir de `DESCONECTADO` sin informar coordenadas, el conductor queda en un punto fijo de Resistencia (`UBICACION_SIMULADA_LATITUD` y `UBICACION_SIMULADA_LONGITUD`). Con el movimiento activo, desde ahí se **desplaza** y M4 ve una ubicación que cambia y se mantiene vigente.

Está **apagado** por defecto: se activa con `SIMULACION_MOVIMIENTO_ACTIVA=true`. Cuando también está encendida la integración con M4 (ver [m4-avisos.md](m4-avisos.md)), cada paso deja su aviso de ubicación en el outbox.

## Cómo se mueve

Cada `SIMULACION_INTERVALO_SEGUNDOS` (5 s por defecto), todo conductor `CONECTADO`, `DISPONIBLE` u `OCUPADO` que tenga ubicación da un paso.

| Situación | Qué hace | Velocidad por defecto | Paso a 5 s |
|---|---|---|---|
| Sin destino (conectado, disponible, u ocupado sin destino) | Paseo aleatorio: conserva el rumbo con un giro de hasta 30° y rebota en el borde del recuadro de Resistencia | 15 km/h | ~21 m |
| `OCUPADO` con destino | Línea recta al destino. Al quedar a un paso o menos, se fija en el destino | 50 km/h | ~69 m |
| `DESCONECTADO` | No se mueve | | |

- El paso sale de la velocidad y del tiempo real desde la última ubicación: `paso = velocidad × segundos transcurridos`, con un tope de dos intervalos para que una pausa del hilo no cause un salto. Con el intervalo configurado el paso es el de la tabla; si el hilo llega unos segundos tarde, el conductor recorre lo que corresponde a ese tiempo y la velocidad efectiva se mantiene.
- Con 50 km/h, un viaje de 3 km dura unos 3,5 minutos.
- Al llegar, el conductor se queda en el destino y **sigue renovando** su ubicación en cada intervalo, como un vehículo detenido que informa su posición. Así M4 no la descarta por su vencimiento de 30 s.
- Si el conductor está fuera del recuadro de Resistencia (porque el cliente informó otras coordenadas), merodea sin borde, pero nunca sale de los rangos válidos de latitud y longitud: cerca de un polo o del antimeridiano rebota o se queda quieto.
- Si a un conductor no se lo puede mover, se registra un aviso, se le renueva la fecha donde está y el resto del lote sigue.
- La línea recta no sigue calles.

## De dónde sale el destino

El `PATCH /conductores/{id}/estado` con `OCUPADO` no trae el viaje, y M3 no registra qué oferta aceptó el conductor en M5. Por eso, **al pasar a `OCUPADO` M3 toma el destino de la última oferta que recibió ese conductor**. Se guarda en el conductor (`destino_latitud` y `destino_longitud`) y se borra al salir de `OCUPADO`.

Es una suposición: si el conductor aceptó una oferta que no es la última, la simulación va a otro destino. Solo cuenta una oferta que venció hace menos de 10 minutos: una más vieja no puede ser la del viaje que acaba de aceptar. Si no hay ninguna, el conductor ocupado merodea. Repetir `OCUPADO` estando ocupado no cambia el destino.

## Qué anula

La simulación renueva la ubicación de todo conductor `CONECTADO`, `DISPONIBLE` u `OCUPADO` que tenga una, sin mirar si su cliente sigue vivo:

- **Anula el vencimiento de 30 s de M4 como señal de vida.** Un conductor cuya app se cerró sin pasar a `DESCONECTADO` sigue figurando con ubicación fresca.
- **Pisa las coordenadas que informe el cliente** pocos segundos después de recibirlas.

Por eso es para entornos de prueba y demostración, **sin clientes que informen GPS real**. Por defecto está apagada.

## Outbox

Cada paso deja un aviso de ubicación en el outbox de M4. Los ya entregados los borra la purga del trabajador pasados 10 minutos (ver [m4-avisos.md](m4-avisos.md)); sin ella la tabla crecería una fila por conductor cada pocos segundos.

## Varias instancias

Cada vuelta bloquea las filas que toma con `FOR UPDATE SKIP LOCKED`, y solo mueve a quien lleva `SIMULACION_INTERVALO_SEGUNDOS` o más sin actualizar su ubicación. Dos instancias no mueven al mismo conductor. El rumbo del paseo se guarda en memoria: si otra instancia toma al conductor, sortea un rumbo nuevo.

## Configuración

| Variable | Qué es | Por defecto |
|---|---|---|
| `SIMULACION_MOVIMIENTO_ACTIVA` | Enciende el movimiento | `false` |
| `SIMULACION_INTERVALO_SEGUNDOS` | Cada cuánto da un paso cada conductor | `5` |
| `SIMULACION_VELOCIDAD_MERODEO_KMH` | Velocidad sin destino | `15` |
| `SIMULACION_VELOCIDAD_VIAJE_KMH` | Velocidad hacia el destino | `50` |

El intervalo debería quedar por debajo de los 30 s de vencimiento de la ubicación en M4; con 5 s hay seis envíos por ventana.
