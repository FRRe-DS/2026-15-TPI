import { esUuid } from "./ids";
import { ErrorAutenticacion } from "./token";

export const NOMBRE_COOKIE_SESION = "sesion_m3";

export interface ConfigKeycloak {
  keycloakUrl?: string;
  realm?: string;
  clientId?: string;
  clientSecret?: string;
}

export interface SesionIniciada {
  accessToken: string;
  expiresIn: number;
  idConductor: string;
}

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

export function leerSesion(
  token: string | null | undefined,
  ahora: number = Date.now()
): { idConductor: string } | null {
  if (!token) return null;
  const payload = leerPayloadToken(token);
  const idConductor = leerIdConductor(token);
  const exp = payload?.exp;
  if (idConductor === null || typeof exp !== "number") return null;
  if (exp * 1000 <= ahora) return null;
  return { idConductor };
}

export function opcionesCookieSesion(maxAge: number, secure: boolean) {
  return {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    maxAge,
    secure,
  } as const;
}

export async function iniciarSesion(
  usuario: string,
  password: string,
  config: ConfigKeycloak = {}
): Promise<SesionIniciada> {
  const url = (config.keycloakUrl ?? process.env.KEYCLOAK_URL ?? "http://localhost:8081").replace(/\/$/, "");
  const realm = config.realm ?? process.env.KEYCLOAK_REALM ?? "m3";
  const clientId = config.clientId ?? process.env.KEYCLOAK_CLIENT_ID ?? "";
  const clientSecret = config.clientSecret ?? process.env.KEYCLOAK_CLIENT_SECRET ?? "";
  const endpoint = `${url}/realms/${realm}/protocol/openid-connect/token`;

  if (!clientId.trim()) {
    throw new ErrorAutenticacion("Falta configurar el cliente de Keycloak.");
  }

  // `m3-desarrollo` es el cliente público de password grant del realm
  // compartido; `m3-front` es el cliente público de Authorization Code + PKCE
  // S256 y no se usa en este login server-side. El cliente local `m3-api` sí
  // lleva secreto. Se omite el campo cuando está vacío.
  const cuerpo = new URLSearchParams({
    grant_type: "password",
    client_id: clientId,
    username: usuario,
    password,
  });
  if (clientSecret.trim()) cuerpo.set("client_secret", clientSecret);

  let response: Response;
  try {
    response = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: cuerpo.toString(),
    });
  } catch (error: unknown) {
    const msg = error instanceof Error ? error.message : String(error);
    throw new ErrorAutenticacion(`Error al conectar con el servidor de autenticación: ${msg}`);
  }

  if (!response.ok) {
    let detalle = response.statusText;
    try {
      const datos = await response.json();
      detalle = datos.error_description || datos.error || detalle;
    } catch {
      // se usa el texto de estado
    }
    throw new ErrorAutenticacion(`Error en autenticación (${response.status}): ${detalle}`);
  }

  const datos = await response.json();
  if (!datos.access_token) {
    throw new ErrorAutenticacion("La respuesta de autenticación no contiene access_token");
  }

  const idConductor = leerIdConductor(datos.access_token);
  if (idConductor === null) {
    throw new ErrorAutenticacion("La cuenta no corresponde a un conductor");
  }

  if (!tieneRolConductor(datos.access_token)) {
    throw new ErrorAutenticacion(
      "La cuenta no tiene el rol CONDUCTOR requerido para iniciar sesión."
    );
  }

  const expiresIn = typeof datos.expires_in === "number" ? datos.expires_in : 60;
  return { accessToken: datos.access_token, expiresIn, idConductor };
}