import "server-only";

import { consultarOfertaAceptadaM5 } from "./api.m5";
import { obtenerCredencialM5 } from "./credencialM5";

export interface OfertaAceptadaVerificada {
  oferta_id: string;
  solicitud_id: string;
  id_conductor: string;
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