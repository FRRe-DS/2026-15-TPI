// Marcador que Next resuelve a vacío en servidor y a error en cliente.
import "server-only";

import { leerRetryAfter } from "./errorIntegracion";

import { esUuid } from "./ids";

/**
 * Cliente HTTP aislado de M6, para usar solo desde el BFF (servidor).
 *
 * Las acciones de T017 y la correlación de T018-A reciben la credencial que
 * resuelve `obtenerCredencialM6`: la sesión ya verificada del conductor, con
 * rol `CONDUCTOR` y emisor/audiencia de M6 validados (#163.4, #167). La
 * correlación solo usa una coincidencia exacta entre requestId y solicitud_id;
 * no elige viajes arbitrariamente.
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

export type EstadoViajeM6 =
  | "PENDING_ARRIVAL"
  | "DRIVER_ARRIVED"
  | "IN_PROGRESS"
  | "COMPLETED"
  | "CANCELLED";

/** TripSummary del contrato: no incluye `requestId`, por eso la correlación consulta el detalle. */
export interface ViajeResumenM6 {
  id: string;
  state: EstadoViajeM6;
}

export interface PaginaViajesM6 {
  items: ViajeResumenM6[];
  page: number;
  pageSize: number;
  total: number;
}

export interface ViajeM6 {
  id: string;
  requestId: string;
  state: EstadoViajeM6;
  clientId: string;
  driverId: string;
  originAddress?: string;
  destinationAddress?: string;
  originLatitude?: number;
  originLongitude?: number;
  destinationLatitude?: number;
  destinationLongitude?: number;
}

export interface OpcionesListarViajesM6 extends OpcionesM6 {
  estados?: readonly EstadoViajeM6[];
  page?: number;
  pageSize?: number;
}

export interface DatosInicioM6 {
  verificationToken: string;
}

/**
 * Cuerpo de `POST /trips/{id}/complete`.
 *
 * M6 4.1.0 admite la distancia informada o estima la distancia a partir del
 * par de coordenadas finales. La app envía ese par sin calcular kilómetros.
 * El contrato también permite un objeto vacío; el cliente de M3 exige datos.
 */
export type DatosFinalizacionM6 =
  | { distanceKm: number; finalLatitude?: never; finalLongitude?: never }
  | { finalLatitude: number; finalLongitude: number; distanceKm?: never };

export interface DatosCancelacionM6 {
  reason: string;
}

export class ErrorM6 extends Error {
  readonly status: number;
  readonly codigo?: string;
  readonly tipo?: string;
  readonly reintentarEnSegundos?: number;

  constructor(
    status: number,
    mensaje: string,
    detalles: { codigo?: string; tipo?: string; reintentarEnSegundos?: number } = {}
  ) {
    super(mensaje);
    this.name = "ErrorM6";
    this.status = status;
    this.codigo = detalles.codigo;
    this.tipo = detalles.tipo;
    this.reintentarEnSegundos = detalles.reintentarEnSegundos;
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

function exigirUuidSolicitud(solicitudId: string): string {
  if (!esUuid(solicitudId)) {
    throw new ErrorM6(400, "El id de la solicitud no es un UUID válido.", {
      codigo: "ID_INVALIDO",
    });
  }
  return solicitudId;
}

function exigirUuidConductor(driverId: string): string {
  if (!esUuid(driverId)) {
    throw new ErrorM6(400, "El id del conductor no es un UUID válido.", {
      codigo: "ID_INVALIDO",
    });
  }
  return driverId;
}

/**
 * Clave por defecto cuando el llamador no coordina una: estable por viaje y
 * acción, y nunca derivada del cuerpo. En particular, no se hashea el
 * `verificationToken` ni las coordenadas finales (#163.6). El cliente debe
 * generar una clave por intento lógico y reutilizarla en los reintentos.
 */
function claveDeAccionPorDefecto(tripId: string, accion: AccionM6): string {
  return `m6:${tripId}:${accion}`;
}

function headersDeAccion(
  tripId: string,
  accion: AccionM6,
  opciones: OpcionesAccionM6,
): Record<string, string> {
  const idempotencyKey = opciones.idempotencyKey?.trim();
  const headers: Record<string, string> = {
    "Idempotency-Key": idempotencyKey || claveDeAccionPorDefecto(tripId, accion),
  };
  if (opciones.ifMatch?.trim()) headers["If-Match"] = opciones.ifMatch;
  return headers;
}

function validarDatosFinalizacion(datos: DatosFinalizacionM6): void {
  const traeDistancia = "distanceKm" in datos && datos.distanceKm !== undefined;
  const traeCoordenadas =
    ("finalLatitude" in datos && datos.finalLatitude !== undefined) ||
    ("finalLongitude" in datos && datos.finalLongitude !== undefined);
  if (traeDistancia && traeCoordenadas) {
    throw new ErrorM6(
      400,
      "Enviá la distancia o las coordenadas finales, no las dos a la vez.",
      { codigo: "DATOS_FINALIZACION_INVALIDOS" }
    );
  }

  if (traeDistancia) {
    if (!Number.isFinite(datos.distanceKm) || datos.distanceKm <= 0) {
      throw new ErrorM6(400, "distanceKm debe ser un número positivo.", {
        codigo: "DATOS_FINALIZACION_INVALIDOS",
      });
    }
    return;
  }

  const { finalLatitude, finalLongitude } = datos;
  if (
    !Number.isFinite(finalLatitude) ||
    finalLatitude < -90 ||
    finalLatitude > 90 ||
    !Number.isFinite(finalLongitude) ||
    finalLongitude < -180 ||
    finalLongitude > 180
  ) {
    throw new ErrorM6(
      400,
      "finalLatitude y finalLongitude deben ser coordenadas válidas enviadas juntas.",
      { codigo: "DATOS_FINALIZACION_INVALIDOS" }
    );
  }
}

function exigirToken(token: string | undefined): string {
  if (typeof token !== "string" || !token.trim()) {
    throw new ErrorM6(
      401,
      "Se requiere el token DRIVER de M1 para llamar a M6.",
      { codigo: "TOKEN_REQUERIDO" }
    );
  }
  return token;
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

  return new ErrorM6(response.status, mensaje, { codigo, tipo, reintentarEnSegundos: leerRetryAfter(response) });
}

async function pedir<T>(
  ruta: string,
  metodo: "GET" | "POST",
  opciones: OpcionesM6,
  cuerpo?: unknown,
  headersAdicionales: Record<string, string> = {}
): Promise<ResultadoM6<T>> {
  const token = exigirToken(opciones.token);
  const headers: Record<string, string> = {
    Authorization: `Bearer ${token}`,
    Accept: "application/json",
    ...headersAdicionales,
  };
  if (cuerpo !== undefined) headers["Content-Type"] = "application/json";

  const signal = AbortSignal.timeout(10_000);
  function verificarTiempoLimite() {
    if (signal.aborted) throw new ErrorM6(0, "M6 no respondió a tiempo.", { codigo: "TIEMPO_AGOTADO" });
  }

  let response: Response;
  try {
    response = await fetch(`${resolverApiUrl(opciones.apiUrl)}${ruta}`, {
      method: metodo,
      headers,
      signal,
      body: cuerpo !== undefined ? JSON.stringify(cuerpo) : undefined,
      cache: "no-store",
    });
  } catch (err: unknown) {
    verificarTiempoLimite();
    const msg = err instanceof Error ? err.message : String(err);
    throw new ErrorM6(0, `Error de conexión con M6: ${msg}`);
  }

  if (!response.ok) throw await leerErrorM6(response);

  return {
    datos: (await response.json().catch(() => {
      verificarTiempoLimite();
      throw new ErrorM6(502, "M6 devolvió una respuesta inconsistente.", { codigo: "RESPUESTA_INCONSISTENTE" });
    })) as T,
    etag: response.headers?.get("etag") ?? undefined,
  };
}

const ESTADOS_ACTIVOS_M6: readonly EstadoViajeM6[] = [
  "PENDING_ARRIVAL",
  "DRIVER_ARRIVED",
  "IN_PROGRESS",
];

const PAGE_SIZE_CORRELACION_M6 = 100;
const MAX_PAGINAS_CORRELACION_M6 = 100;

function errorPaginacionInconsistente(mensaje: string): ErrorM6 {
  return new ErrorM6(
    502,
    `M6 devolvió una página inconsistente: ${mensaje}`,
    { codigo: "PAGINACION_INCONSISTENTE" }
  );
}

function errorRespuestaInconsistente(mensaje: string): ErrorM6 {
  return new ErrorM6(
    502,
    `M6 devolvió una respuesta inconsistente: ${mensaje}`,
    { codigo: "RESPUESTA_INCONSISTENTE" }
  );
}

function validarPaginaM6(
  datos: PaginaViajesM6,
  paginaSolicitada: number,
  revisados: number
): void {
  if (!datos || typeof datos !== "object") {
    throw errorPaginacionInconsistente("no es un objeto paginado.");
  }

  const { items, page, pageSize, total } = datos;
  if (!Array.isArray(items)) {
    throw errorPaginacionInconsistente("`items` no es un arreglo.");
  }
  if (!Number.isInteger(page) || page !== paginaSolicitada) {
    throw errorPaginacionInconsistente(
      `se solicitó la página ${paginaSolicitada} y llegó ${String(page)}.`
    );
  }
  if (!Number.isInteger(pageSize) || pageSize < 1) {
    throw errorPaginacionInconsistente("`pageSize` no es un entero positivo.");
  }
  if (!Number.isInteger(total) || total < 0) {
    throw errorPaginacionInconsistente("`total` no es un entero no negativo.");
  }
  if (items.length > pageSize) {
    throw errorPaginacionInconsistente(
      `llegaron ${items.length} viajes para un pageSize de ${pageSize}.`
    );
  }
  if (total < revisados + items.length) {
    throw errorPaginacionInconsistente(
      `el total ${total} es menor que los viajes ya revisados.`
    );
  }
  if (!items.every((item) => item && typeof item === "object" && esUuid(item.id))) {
    throw errorPaginacionInconsistente("un ítem no trae un `id` UUID.");
  }
}

function rutaListarViajes(opciones: OpcionesListarViajesM6): string {
  const params = new URLSearchParams();
  if (opciones.estados && opciones.estados.length > 0) {
    params.set("state", opciones.estados.join(","));
  }
  if (opciones.page !== undefined) params.set("page", String(opciones.page));
  if (opciones.pageSize !== undefined) {
    params.set("pageSize", String(opciones.pageSize));
  }
  const query = params.toString();
  return query ? `/trips?${query}` : "/trips";
}

export async function listarViajes(
  opciones: OpcionesListarViajesM6
): Promise<ResultadoM6<PaginaViajesM6>> {
  return await pedir<PaginaViajesM6>(rutaListarViajes(opciones), "GET", opciones);
}

export async function obtenerViaje(
  tripId: string,
  opciones: OpcionesM6
): Promise<ResultadoM6<ViajeM6>> {
  return await pedir<ViajeM6>(`/trips/${exigirUuidTrip(tripId)}`, "GET", opciones);
}

/**
 * Busca el viaje de M6 cuya `requestId` coincide exactamente con el
 * `solicitud_id` de la oferta aceptada.
 *
 * `TripSummary` no expone `requestId`, así que se consulta el detalle de cada
 * viaje listado. Solo se acepta el detalle si sigue en uno de los estados solicitados.
 * Devuelve `null` si M5 todavía no creó el viaje. Si hay más de una
 * coincidencia distinta, falla de forma cerrada con
 * `CORRELACION_AMBIGUA` en vez de elegir el primer resultado. También falla si
 * la paginación se repite o llega inconsistente.
 */
export async function buscarViajePorSolicitud(
  solicitudId: string,
  driverId: string,
  opciones: OpcionesM6,
  estados: readonly EstadoViajeM6[] = ESTADOS_ACTIVOS_M6,
): Promise<ResultadoM6<ViajeM6> | null> {
  const idBuscado = exigirUuidSolicitud(solicitudId).toLowerCase();
  const conductorEsperado = exigirUuidConductor(driverId).toLowerCase();
  const idsVistos = new Set<string>();
  let pagina = 1;
  let revisados = 0;
  let coincidencia: ResultadoM6<ViajeM6> | null = null;

  while (true) {
    if (pagina > MAX_PAGINAS_CORRELACION_M6) {
      throw errorPaginacionInconsistente(
        `se superó el máximo de ${MAX_PAGINAS_CORRELACION_M6} páginas.`
      );
    }

    const listado = await listarViajes({
      ...opciones,
      estados,
      page: pagina,
      pageSize: PAGE_SIZE_CORRELACION_M6,
    });
    const datos = listado.datos;
    validarPaginaM6(datos, pagina, revisados);
    const items = datos.items;

    if (items.length === 0) {
      if (revisados < datos.total) {
        throw errorPaginacionInconsistente(
          "llegó una página vacía antes de completar el total."
        );
      }
      break;
    }

    for (const resumen of items) {
      if (idsVistos.has(resumen.id)) {
        throw errorPaginacionInconsistente(
          `el viaje ${resumen.id} apareció en más de una página.`
        );
      }
      idsVistos.add(resumen.id);

      const detalle = await obtenerViaje(resumen.id, opciones);
      if (!detalle.datos || typeof detalle.datos !== "object") {
        throw errorRespuestaInconsistente(
          `el detalle de ${resumen.id} no es un objeto.`
        );
      }
      if (detalle.datos.id !== resumen.id) {
        throw errorRespuestaInconsistente(
          `el detalle de ${resumen.id} llegó con id ${String(detalle.datos.id)}.`
        );
      }
      if (String(detalle.datos.requestId).toLowerCase() !== idBuscado) continue;
      // #163.3: la coincidencia de requestId no alcanza; el viaje tiene que
      // pertenecer al conductor autenticado.
      if (
        !esUuid(detalle.datos.driverId) ||
        detalle.datos.driverId.toLowerCase() !== conductorEsperado
      ) {
        throw new ErrorM6(
          403,
          "El viaje correlacionado pertenece a otro conductor.",
          { codigo: "VIAJE_DE_OTRO_CONDUCTOR" },
        );
      }
      if (!estados.includes(detalle.datos.state)) continue;

      if (coincidencia !== null) {
        throw new ErrorM6(
          409,
          "M6 devolvió más de un viaje para la misma solicitud.",
          { codigo: "CORRELACION_AMBIGUA" }
        );
      }

      coincidencia = { datos: detalle.datos, etag: detalle.etag };
    }

    revisados += items.length;
    if (revisados >= datos.total) break;
    pagina += 1;
  }

  return coincidencia;
}

export async function registrarLlegada(
  tripId: string,
  opciones: OpcionesAccionM6
): Promise<ResultadoM6<ViajeM6>> {
  const id = exigirUuidTrip(tripId);
  return await pedir<ViajeM6>(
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
  return await pedir<ViajeM6>(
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
): Promise<ResultadoM6<ViajeM6>> {
  const id = exigirUuidTrip(tripId);
  validarDatosFinalizacion(datos);
  return await pedir<ViajeM6>(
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
): Promise<ResultadoM6<ViajeM6>> {
  const id = exigirUuidTrip(tripId);
  return await pedir<ViajeM6>(
    `/trips/${id}/cancel`,
    "POST",
    opciones,
    datos,
    headersDeAccion(id, "cancel", opciones)
  );
}
