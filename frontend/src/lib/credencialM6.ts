import "server-only";

import { ErrorApi } from "./api";
import { leerIdConductor, leerRolesRealm } from "./jwt";
/** Roles de conductor admitidos por M6 (el realm local de M3 usa minúsculas). */
const ROLES_CONDUCTOR_M6 = ["CONDUCTOR", "conductor"] as const;

export interface CredencialM6 {
  /** Token JWT del conductor autenticado, con rol `CONDUCTOR`. */
  token: string;
  /** URL base opcional de M6 en el servidor; por defecto `M6_API_URL`. */
  apiUrl?: string;
}

/**
 * Punto único de resolución de la credencial server-side de M6.
 *
 * Reutiliza el token de la sesión del conductor, pero solo si el token fue
 * emitido con el rol `CONDUCTOR` y el claim canónico `id_conductor`. La
 * correspondencia entre `sub` e `id_conductor` para M6 sigue pendiente de
 * confirmación externa; este módulo no usa `sub` como identificador.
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

  return { token, apiUrl: apiUrl?.trim() || process.env.M6_API_URL?.trim() || undefined };
}
