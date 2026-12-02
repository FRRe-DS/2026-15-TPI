import { esUuid } from "./ids";

/**
 * Cliente HTTP aislado de M6 1.0.0, para usar solo desde el BFF (servidor).
 *
 * El token JWT de M1 con rol DRIVER lo recibe explícitamente el llamador:
 * T001 (emisor, claims y obtención de la credencial) sigue pendiente y no se
 * resuelve aquí. Tampoco se decide en este módulo qué llamador está autorizado
 * a invocar estas operaciones ni cómo se correlaciona el viaje con una oferta.
 */
export interface OpcionesM6 {
  token: string;
  apiUrl?: string;
}

export interface OpcionesAccionM6 extends OpcionesM6 {
  /** Permite coordinar reintentos; por defecto se deriva de viaje + acción. */
  idempotencyKey?: string;
  /** Versión (ETag) leída de M6, enviada como If-Match cuando existe. */
  ifMatch?: string;
}

export interface ResultadoM6<T> {
  datos: T;
  etag?: string;
}

export interface DatosInicioM6 {
  verificationToken: string;
}

export interface DatosFinalizacionM6 {
  distanceKm: number;
}

export interface DatosCancelacionM6 {
  reason: string;
}

export class ErrorM6 extends Error {
  readonly status: number;
  readonly codigo?: string;
  readonly tipo?: string;

  constructor(
    status: number,
    mensaje: string,
    detalles: { codigo?: string; tipo?: string } = {}
  ) {
    super(mensaje);
    this.name = "ErrorM6";
    this.status = status;
    this.codigo = detalles.codigo;
    this.tipo = detalles.tipo;
  }
}

type AccionM6 = "arrived" | "start" | "complete" | "cancel";

interface ProblemaM6 {
  type?: unknown;
  title?: unknown;
  detail?: unknown;
  code?: unknown;
  codigo?: unknown;
}

function resolverApiUrl(apiUrl?: string): string {
  const crudo = apiUrl ?? process.env.M6_API_URL;
  if (!crudo) {
    throw new ErrorM6(0, "M6_API_URL no está configurada (variable solo de servidor).");
  }
  return crudo.replace(/\/$/, "");
}

function exigirUuidTrip(tripId: string): string {
  if (!esUuid(tripId)) {
    throw new ErrorM6(400, "El id del viaje no es un UUID válido.", {
      codigo: "ID_INVALIDO",
    });
  }
  return tripId;
}

function headersDeAccion(
  tripId: string,
  accion: AccionM6,
  opciones: OpcionesAccionM6
): Record<string, string> {
  const headers: Record<string, string> = {
    "Idempotency-Key": opciones.idempotencyKey ?? `m6:${tripId}:${accion}`,
  };
  if (opciones.ifMatch !== undefined) headers["If-Match"] = opciones.ifMatch;
  return headers;
}

async function leerErrorM6(response: Response): Promise<ErrorM6> {
  let mensaje = response.statusText || `Error HTTP ${response.status}`;
  let codigo: string | undefined;
  let tipo: string | undefined;

  try {
    const cuerpo = (await response.json()) as ProblemaM6 | null;
    if (cuerpo && typeof cuerpo === "object") {
      if (typeof cuerpo.type === "string") tipo = cuerpo.type;
      if (typeof cuerpo.code === "string") codigo = cuerpo.code;
      else if (typeof cuerpo.codigo === "string") codigo = cuerpo.codigo;
      if (typeof cuerpo.detail === "string") mensaje = cuerpo.detail;
      else if (typeof cuerpo.title === "string") mensaje = cuerpo.title;
    }
  } catch {
    // Sin cuerpo problem+json: se conserva el estado HTTP.
  }

  return new ErrorM6(response.status, mensaje, { codigo, tipo });
}

async function pedir<T>(
  ruta: string,
  metodo: "GET" | "POST",
  opciones: OpcionesM6,
  cuerpo?: unknown,
  headersAdicionales: Record<string, string> = {}
): Promise<ResultadoM6<T>> {
  const headers: Record<string, string> = {
    Authorization: `Bearer ${opciones.token}`,
    Accept: "application/json",
    ...headersAdicionales,
  };
  if (cuerpo !== undefined) headers["Content-Type"] = "application/json";

  let response: Response;
  try {
    response = await fetch(`${resolverApiUrl(opciones.apiUrl)}${ruta}`, {
      method: metodo,
      headers,
      body: cuerpo !== undefined ? JSON.stringify(cuerpo) : undefined,
    });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    throw new ErrorM6(0, `Error de conexión con M6: ${msg}`);
  }

  if (!response.ok) throw await leerErrorM6(response);

  return {
    datos: (await response.json()) as T,
    etag: response.headers?.get("etag") ?? undefined,
  };
}

export async function listarViajes(opciones: OpcionesM6) {
  return await pedir<unknown[]>("/trips", "GET", opciones);
}

export async function obtenerViaje(tripId: string, opciones: OpcionesM6) {
  return await pedir<unknown>(`/trips/${exigirUuidTrip(tripId)}`, "GET", opciones);
}

export async function registrarLlegada(tripId: string, opciones: OpcionesAccionM6) {
  const id = exigirUuidTrip(tripId);
  return await pedir<unknown>(
    `/trips/${id}/arrived`,
    "POST",
    opciones,
    undefined,
    headersDeAccion(id, "arrived", opciones)
  );
}

export async function iniciarViaje(
  tripId: string,
  datos: DatosInicioM6,
  opciones: OpcionesAccionM6
) {
  const id = exigirUuidTrip(tripId);
  return await pedir<unknown>(
    `/trips/${id}/start`,
    "POST",
    opciones,
    datos,
    headersDeAccion(id, "start", opciones)
  );
}

export async function completarViaje(
  tripId: string,
  datos: DatosFinalizacionM6,
  opciones: OpcionesAccionM6
) {
  const id = exigirUuidTrip(tripId);
  return await pedir<unknown>(
    `/trips/${id}/complete`,
    "POST",
    opciones,
    datos,
    headersDeAccion(id, "complete", opciones)
  );
}

export async function cancelarViaje(
  tripId: string,
  datos: DatosCancelacionM6,
  opciones: OpcionesAccionM6
) {
  const id = exigirUuidTrip(tripId);
  return await pedir<unknown>(
    `/trips/${id}/cancel`,
    "POST",
    opciones,
    datos,
    headersDeAccion(id, "cancel", opciones)
  );
}
