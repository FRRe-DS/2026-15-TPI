import "server-only";

import { ErrorApi } from "./api";
import { audienciasDelToken, leerIdConductor, leerPayloadToken, leerRolesRealm } from "./jwt";
import type { SesionVerificada } from "./sesion-verificada";

/**
 * Roles de conductor aceptados por el BFF. El realm local `m3` usa `conductor`
 * y el compartido `CONDUCTOR`; se listan explícitamente, sin `lower()`.
 */
const ROLES_CONDUCTOR_M6 = ["CONDUCTOR", "conductor"] as const;

/**
 * #163.4: issuer y audiencia que M6 debe confirmar. El issuer se deriva del
 * realm configurado; la audiencia no tiene valor por defecto, porque todavía
 * no está acordada con M1 y M6. Sin `M6_AUDIENCE` la credencial queda bloqueada
 * en vez de reenviar el token de sesión sin control.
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

/**
 * Punto único de resolución de la credencial server-side de M6.
 *
 * #163 / SEC-1: recibe una `SesionVerificada`, no un token crudo. La firma,
 * el emisor, el `azp`, el `id_conductor` y el rol ya fueron validados por
 * `verificarSesion` con `jose`. Además se comprueba que el objeto recibido
 * corresponda al token, para que un llamador no pueda mezclar identidades.
 */
export function obtenerCredencialM6(
  sesion: SesionVerificada,
  apiUrl?: string
): CredencialM6 {
  const token = sesion?.token;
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

  const idConductor = leerIdConductor(token);
  if (idConductor === null) {
    throw new ErrorApi(
      403,
      "La sesión no incluye un id_conductor válido para M6.",
      "M6_ID_CONDUCTOR_INVALIDO"
    );
  }

  if (sesion.idConductor !== idConductor) {
    throw new ErrorApi(
      403,
      "La sesión verificada no corresponde al token presentado.",
      "M6_SESION_INCONSISTENTE"
    );
  }

  validarEmisorYAudienciaM6(token);

  return { token, apiUrl: apiUrl?.trim() || process.env.M6_API_URL?.trim() || undefined };
}
