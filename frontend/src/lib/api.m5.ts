// Marcador que Next resuelve a vacío en servidor y a error en cliente.
import "server-only";

import { leerRetryAfter } from "./errorIntegracion";
import { ErrorApi } from "./api";
import { esUuid } from "./ids";

/** Tiempo máximo de espera de M5. No hay reintentos automáticos. */
const TIEMPO_LIMITE_MS = 10_000;

/** Estados que documenta el contrato M5 1.5.3 para esta operación. */
const ESTADOS_DOCUMENTADOS_M5 = new Set([400, 401, 403, 404, 409, 410]);

/** Respuesta admitida por el contrato M5 1.5.3 para responder una oferta. */
export type RespuestaOferta = "aceptado" | "rechazado";

/** Cuerpo obligatorio de `POST /api/v1/ofertas/{oferta_id}/responder`. */
export interface CuerpoRespuestaOferta {
  solicitud_id: string;
  oferta_id: string;
  conductor_id: string;
  respuesta: RespuestaOferta;
}

/** Resultado confirmado por M5. */
export interface ResultadoRespuestaOferta {
  repetida: boolean;
}

export interface OpcionesM5 {
  /** Token ya obtenido y autorizado por el llamador. Este cliente no lo resuelve. */
  token: string;
  /** URL base de M5 en el servidor; por defecto `M5_API_URL`. */
  apiUrl?: string;
}

/**
 * Clasifica el error:
 * - `documentado`: respuesta de error que publica el contrato M5.
 * - `defensivo`: M5 respondió algo fuera del contrato.
 * - `local`: validación previa al envío; no se mandó nada a M5.
 * - `incierto`: la petición salió y no se sabe si M5 la registró (timeout o
 *   error de red). Hay que consultar el estado antes de reintentar.
 */
export type OrigenErrorM5 = "documentado" | "defensivo" | "local" | "incierto";

/** Valores de `motivo` del 409 que publica el contrato M5 1.5.3. */
export type MotivoConflictoM5 = "ya_asignada" | "solicitud_cancelada" | "ya_aceptada";

/**
 * Error de M5 con los datos que publica el contrato `application/problem+json`.
 * Para 409, `motivo` distingue `ya_asignada`, `solicitud_cancelada` y
 * `ya_aceptada`; para 410, `codigo` identifica `oferta_no_vigente`.
 */
export class ErrorM5 extends ErrorApi {
  readonly tipo?: string;
  readonly motivo?: MotivoConflictoM5 | (string & {});
  /** Distingue los errores del contrato de los defensivos y de los locales. */
  readonly origen: OrigenErrorM5;

  constructor(
    status: number,
    mensaje: string,
    detalles: {
      codigo?: string;
      tipo?: string;
      motivo?: string;
      origen?: OrigenErrorM5;
      reintentarEnSegundos?: number;
    } = {}
  ) {
    super(status, mensaje, detalles.codigo, detalles.reintentarEnSegundos);
    this.name = "ErrorM5";
    this.tipo = detalles.tipo;
    this.motivo = detalles.motivo;
    this.origen = detalles.origen ?? "local";
  }
}

interface ProblemaM5 {
  type?: unknown;
  title?: unknown;
  detail?: unknown;
  mensaje?: unknown;
  codigo?: unknown;
  code?: unknown;
  motivo?: unknown;
}

function resolverApiUrl(apiUrl?: string): string {
  const crudo = apiUrl ?? process.env.M5_API_URL;
  if (!crudo?.trim()) {
    throw new ErrorM5(0, "Falta configurar la URL de M5.", {
      codigo: "M5_NO_CONFIGURADO",
    });
  }

  const base = crudo.replace(/\/+$/, "");
  return /\/api\/v\d+$/i.test(base) ? base : `${base}/api/v1`;
}

/** Corta antes de pedir: un id que no es UUID no llega a la URL. */
function exigirUuid(valor: unknown, descripcion: string): string {
  if (!esUuid(valor)) {
    throw new ErrorM5(
      400,
      `El id ${descripcion} no es un UUID válido.`,
      { codigo: "ID_INVALIDO" }
    );
  }
  return valor;
}

function exigirToken(token: string | undefined): string {
  if (typeof token !== "string" || !token.trim()) {
    throw new ErrorM5(
      401,
      "Se requiere un token explícito para llamar a M5.",
      { codigo: "TOKEN_REQUERIDO" }
    );
  }
  return token;
}

function errorTiempoAgotado(): ErrorM5 {
  return new ErrorM5(0, "M5 no respondió dentro del tiempo límite.", {
    codigo: "TIEMPO_AGOTADO",
    origen: "incierto",
  });
}

async function leerError(response: Response): Promise<ErrorM5> {
  let mensaje = `Error HTTP ${response.status}`;
  let codigo: string | undefined;
  let tipo: string | undefined;
  let motivo: string | undefined;

  try {
    const cuerpo = (await response.json()) as ProblemaM5 | null;
    if (cuerpo && typeof cuerpo === "object") {
      if (typeof cuerpo.detail === "string") mensaje = cuerpo.detail;
      else if (typeof cuerpo.title === "string") mensaje = cuerpo.title;
      else if (typeof cuerpo.mensaje === "string") mensaje = cuerpo.mensaje;

      if (typeof cuerpo.type === "string") tipo = cuerpo.type;
      if (typeof cuerpo.codigo === "string") codigo = cuerpo.codigo;
      else if (typeof cuerpo.code === "string") codigo = cuerpo.code;
      if (typeof cuerpo.motivo === "string") motivo = cuerpo.motivo;
    }
  } catch {
    mensaje = response.statusText || mensaje;
  }

  const origen: OrigenErrorM5 = ESTADOS_DOCUMENTADOS_M5.has(response.status)
    ? "documentado"
    : "defensivo";

  return new ErrorM5(response.status, mensaje, {
    codigo,
    tipo,
    motivo,
    origen,
    reintentarEnSegundos: leerRetryAfter(response),
  });
}

async function pedirM5<T>(
  url: string,
  init: RequestInit,
  leer: (response: Response, signal: AbortSignal) => Promise<T>,
): Promise<T> {
  const controlador = new AbortController();
  const { signal } = controlador;
  const temporizador = setTimeout(() => controlador.abort(), TIEMPO_LIMITE_MS);

  try {
    const response = await fetch(url, { ...init, signal });
    if (!response.ok) {
      const error = await leerError(response);
      if (signal.aborted) throw errorTiempoAgotado();
      throw error;
    }
    return await leer(response, signal);
  } catch (err: unknown) {
    if (err instanceof ErrorM5) throw err;
    if (signal.aborted) throw errorTiempoAgotado();

    const mensaje = err instanceof Error ? err.message : String(err);
    throw new ErrorM5(0, `Error de conexión con M5: ${mensaje}`, {
      codigo: "ERROR_CONEXION",
      origen: "incierto",
    });
  } finally {
    clearTimeout(temporizador);
  }
}

async function leerResultado(
  response: Response,
  signal: AbortSignal
): Promise<ResultadoRespuestaOferta> {
  let cuerpo: unknown;

  try {
    cuerpo = await response.json();
  } catch {
    if (signal.aborted) throw errorTiempoAgotado();
    throw new ErrorM5(502, "M5 devolvió una respuesta que no es JSON.", {
      codigo: "RESPUESTA_INCONSISTENTE",
      origen: "defensivo",
    });
  }

  if (
    !cuerpo ||
    typeof cuerpo !== "object" ||
    typeof (cuerpo as { repetida?: unknown }).repetida !== "boolean"
  ) {
    throw new ErrorM5(502, "M5 devolvió un resultado inválido.", {
      codigo: "RESPUESTA_INCONSISTENTE",
      origen: "defensivo",
    });
  }

  return { repetida: (cuerpo as { repetida: boolean }).repetida };
}

/**
 * Cliente server-only para llamar a M5.
 *
 * Recibe el token como argumento explícito: no obtiene credenciales ni decide si el
 * conductor puede responder la oferta (autorización pendiente de T002). El llamador
 * sigue siendo responsable de validar la sesión y la pertenencia de la oferta.
 */
export async function responderOferta(
  cuerpo: CuerpoRespuestaOferta,
  opciones: OpcionesM5
): Promise<ResultadoRespuestaOferta> {
  if (!cuerpo || typeof cuerpo !== "object") {
    throw new ErrorM5(400, "El cuerpo de la respuesta de la oferta es inválido.", {
      codigo: "CUERPO_INVALIDO",
    });
  }

  const ofertaId = exigirUuid(cuerpo.oferta_id, "de la oferta");
  const solicitudId = exigirUuid(cuerpo.solicitud_id, "de la solicitud");
  const conductorId = exigirUuid(cuerpo.conductor_id, "del conductor");

  if (cuerpo.respuesta !== "aceptado" && cuerpo.respuesta !== "rechazado") {
    throw new ErrorM5(
      400,
      "La respuesta de la oferta debe ser 'aceptado' o 'rechazado'.",
      { codigo: "RESPUESTA_INVALIDA" }
    );
  }

  const token = exigirToken(opciones?.token);
  const apiUrl = resolverApiUrl(opciones?.apiUrl);
  const cuerpoContrato = {
    solicitud_id: solicitudId,
    oferta_id: ofertaId,
    conductor_id: conductorId,
    respuesta: cuerpo.respuesta,
  };

  return pedirM5(`${apiUrl}/ofertas/${ofertaId}/responder`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: "application/json",
      "Content-Type": "application/json",
    },
    body: JSON.stringify(cuerpoContrato),
  }, leerResultado);
}

/** Alias explícito para el llamador que quiera distinguir el cliente de M5. */
export const responderOfertaM5 = responderOferta;

type EstadoRespuestaM5 = "aceptada" | "rechazada";

interface OfertaRespondidaM5 {
  oferta_id: string;
  solicitud_id: string;
  conductor_id: string;
  estado: EstadoRespuestaM5;
}

export async function consultarRespuestaOfertaM5(
  ofertaId: string,
  conductorId: string,
  opciones: OpcionesM5,
  estado: EstadoRespuestaM5,
): Promise<OfertaRespondidaM5 | null> {
  exigirUuid(ofertaId, "de la oferta");
  exigirUuid(conductorId, "del conductor");

  const token = exigirToken(opciones?.token);
  const apiUrl = resolverApiUrl(opciones?.apiUrl);

  return pedirM5(`${apiUrl}/conductores/${conductorId}/ofertas?estado=${estado}`, {
    method: "GET",
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: "application/json",
    },
    cache: "no-store",
  }, async (response, signal) => {
    const datos: unknown = await response.json().catch(() => {
      if (signal.aborted) throw errorTiempoAgotado();
      return null;
    });

    if (!Array.isArray(datos)) {
      throw new ErrorM5(
        502,
        "M5 devolvió una lista de ofertas inválida.",
        { codigo: "RESPUESTA_INCONSISTENTE" }
      );
    }

    const coincidencias = datos.filter(
      (oferta) =>
        oferta &&
        typeof oferta === "object" &&
        oferta.oferta_id === ofertaId &&
        oferta.conductor_id === conductorId &&
        oferta.estado === estado &&
        esUuid(oferta.solicitud_id)
    );

    if (coincidencias.length > 1) {
      throw new ErrorM5(
        409,
        "M5 devolvió múltiples coincidencias para la oferta.",
        { codigo: "OFERTA_AMBIGUA" }
      );
    }

    if (coincidencias.length === 0) {
      return null;
    }

    return {
      oferta_id: coincidencias[0].oferta_id,
      solicitud_id: coincidencias[0].solicitud_id,
      conductor_id: coincidencias[0].conductor_id,
      estado,
    };
  });
}
export type OfertaAceptadaM5 = OfertaRespondidaM5 & { estado: "aceptada" };

/** Oferta que devuelve el listado de M5, con su fecha de respuesta. */
export interface OfertaListadaM5 {
  oferta_id: string;
  solicitud_id: string;
  conductor_id: string;
  respondida_en?: string | null;
}

async function listarOfertasM5(
  conductorId: string,
  estado: "pendiente" | "aceptada",
  opciones: OpcionesM5,
): Promise<OfertaListadaM5[]> {
  const idConductor = exigirUuid(conductorId, "del conductor");
  const token = exigirToken(opciones?.token);
  const apiUrl = resolverApiUrl(opciones?.apiUrl);

  return pedirM5(
    `${apiUrl}/conductores/${idConductor}/ofertas?estado=${estado}`,
    {
      method: "GET",
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: "application/json",
      },
      cache: "no-store",
    },
    async (response, signal) => {
      const datos: unknown = await response.json().catch(() => {
        if (signal.aborted) throw errorTiempoAgotado();
        return null;
      });

      if (!Array.isArray(datos)) {
        throw new ErrorM5(
          502,
          "M5 devolvió una lista de ofertas inválida.",
          { codigo: "RESPUESTA_INCONSISTENTE" }
        );
      }

      const validas = datos.filter((oferta) => {
        if (!oferta || typeof oferta !== "object") return false;
        const item = oferta as Record<string, unknown>;
        return (
          esUuid(item.oferta_id) &&
          esUuid(item.solicitud_id) &&
          item.conductor_id === idConductor &&
          item.estado === estado
        );
      });

      const porId = new Map<string, OfertaListadaM5>();
      for (const oferta of validas) {
        const item = oferta as Record<string, unknown>;
        const ofertaId = item.oferta_id as string;
        porId.set(ofertaId, {
          oferta_id: ofertaId,
          solicitud_id: item.solicitud_id as string,
          conductor_id: item.conductor_id as string,
          respondida_en:
            typeof item.respondida_en === "string" ? item.respondida_en : null,
        });
      }
      return [...porId.values()];
    }
  );
}

/**
 * Lista las ofertas aceptadas del conductor. Sirve para recuperar el viaje
 * activo cuando la app entra a `/viaje` sin el query `?oferta=`.
 */
export async function listarOfertasAceptadasM5(
  conductorId: string,
  opciones: OpcionesM5,
): Promise<OfertaListadaM5[]> {
  return listarOfertasM5(conductorId, "aceptada", opciones);
}

/**
 * Lista las ofertas que M5 todavía considera pendientes. La pantalla de
 * solicitudes la usa para no volver a mostrar ofertas ya aceptadas.
 */
export async function listarOfertasPendientesM5(
  conductorId: string,
  opciones: OpcionesM5,
): Promise<OfertaListadaM5[]> {
  return listarOfertasM5(conductorId, "pendiente", opciones);
}

export async function consultarOfertaAceptadaM5(
  ofertaId: string,
  conductorId: string,
  opciones: OpcionesM5,
): Promise<OfertaAceptadaM5 | null> {
  const oferta = await consultarRespuestaOfertaM5(ofertaId, conductorId, opciones, "aceptada");
  return oferta ? { ...oferta, estado: "aceptada" } : null;
}
