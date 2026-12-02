import "next/dist/compiled/server-only";

import { ErrorApi } from "./api";
import { leerIdConductor, leerRolesRealm } from "./sesion";
import { consultarOfertaAceptadaM5 } from "./api.m5";
import { obtenerCredencialM5 } from "./credencialM5";
/** Rol que M6 exige para las acciones del conductor. */
const ROL_CONDUCTOR_M6 = "CONDUCTOR";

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
  if (!roles.includes(ROL_CONDUCTOR_M6)) {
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