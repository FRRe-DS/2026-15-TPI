import "server-only";

import {
  consultarOfertaAceptadaM5,
  listarOfertasAceptadasM5,
} from "./api.m5";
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

/**
 * Recupera la aceptación activa más reciente del conductor. Se usa cuando la
 * app entra a `/viaje` sin el query `?oferta=` (por ejemplo, al recargar o al
 * volver a la pantalla desde el menú).
 */
export async function buscarOfertaAceptadaM5(
  idConductor: string,
): Promise<OfertaAceptadaVerificada | null> {
  const credencial = await obtenerCredencialM5();
  const ofertas = await listarOfertasAceptadasM5(idConductor, credencial);

  if (ofertas.length === 0) {
    return null;
  }

  const [masReciente] = [...ofertas].sort((a, b) =>
    (b.respondida_en ?? "").localeCompare(a.respondida_en ?? "")
  );

  return {
    oferta_id: masReciente.oferta_id,
    solicitud_id: masReciente.solicitud_id,
    id_conductor: masReciente.conductor_id,
  };
}