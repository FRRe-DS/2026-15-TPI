import type { SesionVerificada } from "../lib/sesion-verificada";

/**
 * Helper único para tests de páginas: simula la verificación criptográfica de
 * `verificarSesion` sin firmar el token. Acepta tokens vigentes con
 * `id_conductor` y rechaza vencidos o sin identidad.
 */
export function verificarSesionDePrueba(
  token: string | null | undefined,
): SesionVerificada | null {
  if (!token) return null;
  try {
    const payload = JSON.parse(
      Buffer.from(token.split(".")[1], "base64url").toString("utf8"),
    ) as Record<string, unknown>;
    if (typeof payload.exp !== "number" || payload.exp * 1000 <= Date.now()) {
      return null;
    }
    if (typeof payload.id_conductor !== "string") return null;
    return { idConductor: payload.id_conductor, token, roles: ["CONDUCTOR"] };
  } catch {
    return null;
  }
}
