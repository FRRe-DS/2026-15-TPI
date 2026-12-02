import { ErrorApi } from "./api";
import { esUuid } from "./ids";

/** Respuesta admitida por el contrato M5 1.5.0 para responder una oferta. */
export type RespuestaOferta = "aceptado" | "rechazado";

/** Cuerpo obligatorio de `POST /ofertas/{oferta_id}/responder`. */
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

function resolverApiUrl(apiUrl?: string): string {
  const crudo = apiUrl ?? process.env.M5_API_URL;
  if (!crudo?.trim()) {
    throw new ErrorApi(0, "Falta configurar la URL de M5.", "M5_NO_CONFIGURADO");
  }
  return crudo.replace(/\/+$/, "");
}

/** Corta antes de pedir: un id que no es UUID no llega a la URL. */
function exigirUuid(valor: string, descripcion: string): string {
  if (!esUuid(valor)) {
    throw new ErrorApi(400, `El id ${descripcion} no es un UUID válido.`, "ID_INVALIDO");
  }
  return valor;
}

function exigirToken(token: string | undefined): string {
  if (!token?.trim()) {
    throw new ErrorApi(
      401,
      "Se requiere un token explícito para responder la oferta en M5.",
      "TOKEN_REQUERIDO"
    );
  }
  return token;
}

async function leerError(response: Response): Promise<ErrorApi> {
  let mensaje = `Error HTTP ${response.status}`;
  let codigo: string | undefined;

  try {
    const cuerpo = await response.json();
    if (cuerpo && typeof cuerpo === "object") {
      if (typeof cuerpo.mensaje === "string") mensaje = cuerpo.mensaje;
      else if (typeof cuerpo.detail === "string") mensaje = cuerpo.detail;
      else if (typeof cuerpo.title === "string") mensaje = cuerpo.title;

      if (typeof cuerpo.codigo === "string") codigo = cuerpo.codigo;
      else if (typeof cuerpo.code === "string") codigo = cuerpo.code;
    }
  } catch {
    mensaje = response.statusText || mensaje;
  }

  return new ErrorApi(response.status, mensaje, codigo);
}

/**
 * Cliente server-only para responder una oferta en M5.
 *
 * Recibe el token como argumento explícito: no obtiene credenciales ni decide si el
 * conductor puede responder la oferta (autorización pendiente de T002). El llamador
 * sigue siendo responsable de validar la sesión y la pertenencia de la oferta.
 */
export async function responderOferta(
  cuerpo: CuerpoRespuestaOferta,
  opciones: OpcionesM5
): Promise<ResultadoRespuestaOferta> {
  const ofertaId = exigirUuid(cuerpo.oferta_id, "de la oferta");
  exigirUuid(cuerpo.solicitud_id, "de la solicitud");
  exigirUuid(cuerpo.conductor_id, "del conductor");

  if (cuerpo.respuesta !== "aceptado" && cuerpo.respuesta !== "rechazado") {
    throw new ErrorApi(
      400,
      "La respuesta de la oferta debe ser 'aceptado' o 'rechazado'.",
      "RESPUESTA_INVALIDA"
    );
  }

  const token = exigirToken(opciones.token);
  const apiUrl = resolverApiUrl(opciones.apiUrl);

  let response: Response;
  try {
    response = await fetch(`${apiUrl}/ofertas/${ofertaId}/responder`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: "application/json",
        "Content-Type": "application/json",
      },
      body: JSON.stringify(cuerpo),
    });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    throw new ErrorApi(0, `Error de conexión con M5: ${msg}`);
  }

  if (!response.ok) throw await leerError(response);
  return (await response.json()) as ResultadoRespuestaOferta;
}

/** Alias explícito para el llamador que quiera distinguir el cliente de M5. */
export const responderOfertaM5 = responderOferta;
