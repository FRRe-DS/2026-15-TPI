import { ErrorApi } from "./errorIntegracion";

export interface PuntoUbicacion {
  latitud: number;
  longitud: number;
}

export interface OpcionesSimuladorUbicacion {
  recorrido: readonly PuntoUbicacion[];
  enviar: (punto: PuntoUbicacion) => void | Promise<void>;
  estaOcupado: () => boolean;
  intervaloMs?: number;
  alError?: (error: unknown) => void;
}

export interface SimuladorUbicacion {
  detener: () => void;
}

export interface RespuestaEnvioUbicacion {
  enviada: boolean;
  latitud: number;
  longitud: number;
}

export interface OpcionesEnvioUbicacion {
  fetchImpl?: typeof fetch;
  ruta?: string;
}

export interface OpcionesSimuladorUbicacionActiva {
  recorrido: readonly PuntoUbicacion[];
  estaOcupado: () => boolean;
  intervaloMs?: number;
  alError?: (error: unknown) => void;
  fetchImpl?: typeof fetch;
  ruta?: string;
}

const INTERVALO_POR_DEFECTO_MS = 5000;
const DECIMALES = 6;

function redondear(valor: number): number {
  const factor = 10 ** DECIMALES;
  const redondeado = Math.round(valor * factor) / factor;
  return Object.is(redondeado, -0) ? 0 : redondeado;
}

/**
 * Genera `cantidad` puntos equiespaciados entre el origen y el destino,
 * incluyendo ambos extremos.
 */
export function generarRecorrido(
  origen: PuntoUbicacion,
  destino: PuntoUbicacion,
  cantidad: number
): PuntoUbicacion[] {
  if (!Number.isInteger(cantidad) || cantidad < 2) {
    throw new RangeError("El recorrido necesita al menos dos puntos.");
  }

  const tramos = cantidad - 1;
  const puntos: PuntoUbicacion[] = [];

  for (let indice = 0; indice < cantidad; indice += 1) {
    const avance = indice / tramos;
    puntos.push({
      latitud: redondear(origen.latitud + (destino.latitud - origen.latitud) * avance),
      longitud: redondear(
        origen.longitud + (destino.longitud - origen.longitud) * avance
      ),
    });
  }

  return puntos;
}

/**
 * Envía una coordenada a la ruta server-side de M3.
 * El contrato 3.0.1 no admite timestamp: solo viajan latitud y longitud juntas
 * y M3 fija `fecha_act_ubic` con la hora del servidor.
 */
export async function enviarUbicacionM3(
  punto: PuntoUbicacion,
  opciones: OpcionesEnvioUbicacion = {}
): Promise<RespuestaEnvioUbicacion> {
  const fetchImpl = opciones.fetchImpl ?? fetch;

  let response: Response;
  try {
    response = await fetchImpl(opciones.ruta ?? "/api/ubicacion", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify({
        latitud: punto.latitud,
        longitud: punto.longitud,
      }),
    });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    throw new ErrorApi(0, `Error de conexión al enviar la ubicación: ${msg}`);
  }

  if (!response.ok) throw await leerErrorUbicacion(response);
  return (await response.json()) as RespuestaEnvioUbicacion;
}

async function leerErrorUbicacion(response: Response): Promise<ErrorApi> {
  let mensaje = `Error HTTP ${response.status}`;
  let codigo: string | undefined;

  try {
    const cuerpo = await response.json();
    if (cuerpo && typeof cuerpo === "object") {
      if (typeof cuerpo.mensaje === "string") mensaje = cuerpo.mensaje;
      if (typeof cuerpo.codigo === "string") codigo = cuerpo.codigo;
    }
  } catch {
    mensaje = response.statusText || mensaje;
  }

  return new ErrorApi(response.status, mensaje, codigo);
}

/**
 * Recorre los puntos enviando cada uno con latitud y longitud juntas.
 * Solo transmite mientras `estaOcupado()` sea verdadero y se detiene al
 * terminar el recorrido o al llamar a `detener()`.
 */
export function iniciarSimuladorUbicacion({
  recorrido,
  enviar,
  estaOcupado,
  intervaloMs = INTERVALO_POR_DEFECTO_MS,
  alError,
}: OpcionesSimuladorUbicacion): SimuladorUbicacion {
  let indice = 0;
  let detenido = false;
  let temporizador: ReturnType<typeof setTimeout> | null = null;

  const detener = () => {
    detenido = true;
    if (temporizador !== null) {
      clearTimeout(temporizador);
      temporizador = null;
    }
  };

  const programarSiguiente = () => {
    if (detenido) return;
    if (!estaOcupado() || indice >= recorrido.length) {
      detener();
      return;
    }
    temporizador = setTimeout(() => {
      void enviarSiguiente();
    }, intervaloMs);
  };

  const enviarSiguiente = async () => {
    if (detenido) return;
    if (!estaOcupado() || indice >= recorrido.length) {
      detener();
      return;
    }

    const punto = recorrido[indice];
    indice += 1;

    try {
      await enviar(punto);
    } catch (error: unknown) {
      alError?.(error);
    }

    programarSiguiente();
  };

  void enviarSiguiente();

  return { detener };
}

/** Conecta el recorrido del viaje activo con la ruta M3 de ubicación. */
export function iniciarSimuladorUbicacionActiva(
  opciones: OpcionesSimuladorUbicacionActiva
): SimuladorUbicacion {
  return iniciarSimuladorUbicacion({
    recorrido: opciones.recorrido,
    estaOcupado: opciones.estaOcupado,
    intervaloMs: opciones.intervaloMs,
    alError: opciones.alError,
    enviar: async (punto) => {
      await enviarUbicacionM3(punto, {
        fetchImpl: opciones.fetchImpl,
        ruta: opciones.ruta,
      });
    },
  });
}
