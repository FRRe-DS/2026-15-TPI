import "next/dist/compiled/server-only";

import { ErrorApi } from "./api";
import { leerIdConductor, leerPayloadToken, leerRolesRealm } from "./sesion";
import { consultarOfertaAceptadaM5 } from "./api.m5";
import { obtenerCredencialM5 } from "./credencialM5";
/**
 * Roles de conductor aceptados por el BFF. El realm local `m3` usa `conductor`
 * y el compartido `CONDUCTOR`; se listan explícitamente, sin `lower()`.
 */
const ROLES_CONDUCTOR_M6 = ["CONDUCTOR", "conductor"] as const;

/**
 * #163.4/#167: el issuer se deriva del realm configurado y M1/M6 confirmaron
 * `m3-bff` como audiencia/azp del token del conductor. La audiencia se lee de
 * entorno y no tiene valor por defecto: sin `M6_AUDIENCE` la credencial falla
 * cerrada en vez de reenviar el token de sesión sin control.
 */
function resolverIssuerM6(): string {
  const explicito = (process.env.KEYCLOAK_ISSUER ?? "").trim();
  if (explicito) return explicito.replace(/\/+$/, "");
  const url = (
    (process.env.KEYCLOAK_PUBLIC_URL ?? "").trim() ||
    (process.env.KEYCLOAK_URL ?? "").trim()
  ).replace(/\/+$/, "");
  const realm = (process.env.KEYCLOAK_REALM ?? "m3").trim() || "m3";
  return url ? `${url}/realms/${realm}` : "";
}

function resolverAudienciaM6(): string {
  return (process.env.M6_AUDIENCE ?? "").trim();
}

function audienciasDelToken(token: string): string[] {
  const aud = leerPayloadToken(token)?.aud;
  if (typeof aud === "string") return [aud];
  if (!Array.isArray(aud)) return [];
  return aud.filter((valor): valor is string => typeof valor === "string");
}

function validarEmisorYAudienciaM6(token: string): void {
  const issuer = resolverIssuerM6();
  if (!issuer) {
    throw new ErrorApi(
      503,
      "Falta configurar KEYCLOAK_ISSUER (o KEYCLOAK_URL) para llamar a M6.",
      "M6_EMISOR_NO_CONFIGURADO"
    );
  }

  const audiencia = resolverAudienciaM6();
  if (!audiencia) {
    throw new ErrorApi(
      503,
      "Falta configurar M6_AUDIENCE con el valor confirmado por M6.",
      "M6_AUDIENCIA_NO_CONFIGURADA"
    );
  }

  const payload = leerPayloadToken(token);
  if (!payload || payload.iss !== issuer) {
    throw new ErrorApi(
      403,
      "El token de la sesión no fue emitido por el realm configurado para M6.",
      "M6_EMISOR_INVALIDO"
    );
  }

  const azp = typeof payload.azp === "string" ? payload.azp : "";
  if (azp !== audiencia && !audienciasDelToken(token).includes(audiencia)) {
    throw new ErrorApi(
      403,
      "El token de la sesión no está dirigido a M6.",
      "M6_AUDIENCIA_INVALIDA"
    );
  }
}

export interface CredencialM6 {
  /** Token JWT del conductor autenticado, con rol `CONDUCTOR`. */
  token: string;
  /** URL base opcional de M6 en el servidor; por defecto `M6_API_URL`. */
  apiUrl?: string;
}

export interface OfertaAceptadaVerificada {
  oferta_id: string;
  solicitud_id: string;
  id_conductor: string;
}

/**
 * Punto único de resolución de la credencial server-side de M6.
 *
 * Reutiliza el token de la sesión del conductor, pero solo si el token fue
 * emitido con el rol `CONDUCTOR`, el claim canónico `id_conductor` y la
 * audiencia/`azp` `m3-bff` confirmada por M1/M6. M1 confirmó además que `sub`
 * coincide con `id_conductor` para `conductor.m3`; este módulo mantiene el
 * claim explícito para no depender de esa equivalencia en otros usuarios.
 */
export function obtenerCredencialM6(
  token: string,
  apiUrl?: string
): CredencialM6 {
  if (typeof token !== "string" || !token.trim()) {
    throw new ErrorApi(
      401,
      "Se requiere la sesión del conductor para llamar a M6.",
      "TOKEN_REQUERIDO"
    );
  }

  const roles = leerRolesRealm(token) ?? [];
  if (!ROLES_CONDUCTOR_M6.some((rol) => roles.includes(rol))) {
    throw new ErrorApi(
      403,
      "La sesión no tiene el rol CONDUCTOR requerido por M6.",
      "M6_ROL_NO_AUTORIZADO"
    );
  }

  if (leerIdConductor(token) === null) {
    throw new ErrorApi(
      403,
      "La sesión no incluye un id_conductor válido para M6.",
      "M6_ID_CONDUCTOR_INVALIDO"
    );
  }

  validarEmisorYAudienciaM6(token);

  return { token, apiUrl: apiUrl?.trim() || process.env.M6_API_URL?.trim() || undefined };
}

/**
 * Verifica en M5 que la oferta fue aceptada por el conductor
 * autenticado antes de correlacionarla con un viaje de M6.
 *
 * Los permisos efectivos de lectura del token de servicio
 * siguen pendientes de validación en el entorno de integración.
 */
export async function verificarOfertaAceptadaM5(
  ofertaId: string,
  idConductor: string,
): Promise<OfertaAceptadaVerificada | null> {
  const credencial = await obtenerCredencialM5();

  const oferta = await consultarOfertaAceptadaM5(
    ofertaId,
    idConductor,
    credencial,
  );

  if (!oferta) {
    return null;
  }

  return {
    oferta_id: oferta.oferta_id,
    solicitud_id: oferta.solicitud_id,
    id_conductor: oferta.conductor_id,
  };
}