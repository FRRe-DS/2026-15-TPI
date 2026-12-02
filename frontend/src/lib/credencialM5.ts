import "next/dist/compiled/server-only";

import { ErrorApi } from "./api";

export interface CredencialM5 {
  /** Token ya autorizado por T002. Nunca se envía al navegador. */
  token: string;
  /** URL base opcional de M5 en el servidor; por defecto `M5_API_URL`. */
  apiUrl?: string;
}

/**
 * Punto único de resolución de la credencial server-side de M5.
 *
 * T002 todavía no autoriza una fuente para esa credencial ni permite reutilizar
 * la sesión de M3. Hasta que se resuelva, esta función corta antes de cualquier
 * llamada real. No se leen variables de entorno ni se inventan credenciales.
 */
export function obtenerCredencialM5(): CredencialM5 {
  throw new ErrorApi(
    501,
    "La respuesta en M5 sigue pendiente de autorización (T002).",
    "M5_NO_CONECTADO",
  );
}
