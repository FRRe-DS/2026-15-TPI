import { esUuid } from "./ids";

/** Roles de realm admitidos por el backend de M3 y por el realm compartido. */
const ROLES_CONDUCTOR = ["CONDUCTOR", "conductor"] as const;

/** Decodifica el payload sin validar la firma: la validan la API y los servicios. */
export function leerPayloadToken(token: string): Record<string, unknown> | null {
  const partes = token.split(".");
  if (partes.length !== 3) return null;
  try {
    const json = Buffer.from(partes[1], "base64url").toString("utf8");
    const payload: unknown = JSON.parse(json);
    return payload !== null && typeof payload === "object"
      ? (payload as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

/**
 * Lee los roles de realm del token. El realm compartido usa mayúsculas y el
 * realm local de M3 usa minúsculas; ambos formatos se conservan tal cual.
 */
export function leerRolesRealm(token: string): string[] | null {
  const realmAccess = leerPayloadToken(token)?.realm_access;
  if (realmAccess === null || typeof realmAccess !== "object") return null;
  const roles = (realmAccess as { roles?: unknown }).roles;
  if (!Array.isArray(roles)) return null;
  return roles.filter((rol): rol is string => typeof rol === "string");
}

/** Indica si el token tiene el rol de conductor en cualquiera de sus variantes. */
export function tieneRolConductor(token: string): boolean {
  const roles = leerRolesRealm(token) ?? [];
  return ROLES_CONDUCTOR.some((rol) => roles.includes(rol));
}

/** Lee el claim id_conductor sin validar la firma: la valida la API. */
export function leerIdConductor(token: string): string | null {
  const id = leerPayloadToken(token)?.id_conductor;
  return esUuid(id) ? id : null;
}

export function audienciasDelToken(token: string): string[] {
  const aud = leerPayloadToken(token)?.aud;
  if (typeof aud === "string") return [aud];
  if (!Array.isArray(aud)) return [];
  return aud.filter((valor): valor is string => typeof valor === "string");
}
