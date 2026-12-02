import "next/dist/compiled/server-only";

import { ErrorApi } from "./api";

export interface CredencialM6 {
  /** Token JWT de M1 con rol DRIVER ya autorizado por T001. */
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
 * T001 todavía no autoriza una fuente para el JWT `DRIVER` ni permite
 * reutilizar la sesión de M3. Hasta que se resuelva, esta función corta antes
 * de cualquier llamada real. No se leen variables de entorno ni se inventan
 * credenciales.
 */
export function obtenerCredencialM6(): CredencialM6 {
  throw new ErrorApi(
    501,
    "La credencial DRIVER de M6 sigue pendiente de autorización (T001).",
    "M6_NO_CONECTADO",
  );
}

/**
 * Verifica server-side que la oferta fue aceptada por el conductor autenticado
 * antes de correlacionarla con un viaje de M6.
 *
 * `GET /conductores/{id_conductor}/solicitudes` no sirve para esta verificación:
 * M3 3.0.1 no registra la respuesta de la oferta. La confirmación autorizada
 * depende de T002 y de un camino de lectura/confirmación en M5 todavía no
 * aprobado. Hasta entonces se corta sin fabricar una aceptación ni un viaje.
 */
export async function verificarOfertaAceptadaM5(
  _ofertaId: string,
  _idConductor: string,
): Promise<OfertaAceptadaVerificada | null> {
  throw new ErrorApi(
    501,
    "La verificación de la oferta aceptada por el conductor sigue pendiente de autorización (T002). No se puede correlacionar el viaje real.",
    "ACEPTACION_NO_VERIFICABLE",
  );
}
