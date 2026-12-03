import "next/dist/compiled/server-only";

import {
  createLocalJWKSet,
  createRemoteJWKSet,
  jwtVerify,
  type JSONWebKeySet,
  type JWTPayload,
} from "jose";
import { esUuid } from "./ids";

/**
 * Verificación criptográfica de la cookie de sesión en el BFF.
 *
 * `leerSesion` (en `sesion.ts`) solo decodifica el payload y sirve para el guard
 * de rutas del proxy. Toda decisión de autorización que use la identidad del
 * conductor (responder ofertas, consultar viajes, actualizar ubicación) debe
 * pasar por `verificarSesion`, que valida firma, emisor, `azp`, vencimiento,
 * `id_conductor` y rol.
 */

/** Roles de realm que habilitan la app del conductor. */
const ROLES_CONDUCTOR = ["CONDUCTOR", "conductor"] as const;

/** Algoritmo aceptado por el realm de Keycloak. */
const ALGORITMOS = ["RS256"] as const;

export interface SesionVerificada {
  /** Claim canónico que identifica al conductor en M3 y M5. */
  idConductor: string;
  /** Token original, ya verificado, para reenviarlo a M3/M6. */
  token: string;
  /** Roles de realm del token verificado. */
  roles: string[];
}

export interface ConfigVerificacionSesion {
  issuer?: string;
  jwksUrl?: string;
  clientId?: string;
}

/**
 * Solo para pruebas: permite inyectar un JWKS local y evitar la descarga
 * remota. En producción siempre se usa el JWKS configurado por entorno.
 */
let jwksLocal: JSONWebKeySet | null = null;

export function configurarJwksLocalParaPruebas(jwks: JSONWebKeySet | null): void {
  jwksLocal = jwks;
}

let jwksRemoto: {
  url: string;
  set: ReturnType<typeof createRemoteJWKSet>;
} | null = null;

function sinBarraFinal(valor: string): string {
  return valor.replace(/\/+$/, "");
}

function resolverConfiguracion(config: ConfigVerificacionSesion) {
  const realm = (process.env.KEYCLOAK_REALM ?? "m3").trim() || "m3";
  const urlInterna = sinBarraFinal(
    (process.env.KEYCLOAK_URL ?? "").trim(),
  );
  const urlPublica = sinBarraFinal(
    (process.env.KEYCLOAK_PUBLIC_URL ?? "").trim(),
  );

  const issuer = sinBarraFinal(
    config.issuer?.trim() ||
      (process.env.KEYCLOAK_ISSUER ?? "").trim() ||
      (urlPublica || urlInterna
        ? `${urlPublica || urlInterna}/realms/${realm}`
        : ""),
  );
  const jwksUrl = (
    config.jwksUrl?.trim() ||
    (process.env.KEYCLOAK_JWKS_URL ?? "").trim() ||
    (urlInterna
      ? `${urlInterna}/realms/${realm}/protocol/openid-connect/certs`
      : "")
  ).trim();
  const clientId = (
    config.clientId?.trim() ||
    (process.env.KEYCLOAK_CLIENT_ID ?? "").trim()
  ).trim();

  return { issuer, jwksUrl, clientId };
}

function resolverJwks(jwksUrl: string) {
  if (jwksLocal) return createLocalJWKSet(jwksLocal);
  if (!jwksUrl) {
    throw new Error(
      "Falta configurar KEYCLOAK_JWKS_URL (o KEYCLOAK_URL) para verificar la sesión."
    );
  }
  if (!jwksRemoto || jwksRemoto.url !== jwksUrl) {
    jwksRemoto = {
      url: jwksUrl,
      set: createRemoteJWKSet(new URL(jwksUrl)),
    };
  }
  return jwksRemoto.set;
}

function rolesDelPayload(payload: JWTPayload): string[] {
  const realmAccess = payload.realm_access;
  if (!realmAccess || typeof realmAccess !== "object") return [];
  const roles = (realmAccess as { roles?: unknown }).roles;
  if (!Array.isArray(roles)) return [];
  return roles.filter((rol): rol is string => typeof rol === "string");
}

/**
 * Devuelve la sesión solo si la cookie es un JWT RS256 firmado por el realm
 * configurado, vigente, emitido para el cliente del BFF, con `id_conductor`
 * UUID y un rol de conductor permitido. Cualquier fallo devuelve `null` para
 * que el llamador redirija al login.
 */
export async function verificarSesion(
  token: string | null | undefined,
  config: ConfigVerificacionSesion = {},
): Promise<SesionVerificada | null> {
  if (typeof token !== "string" || !token.trim()) return null;

  const { issuer, jwksUrl, clientId } = resolverConfiguracion(config);
  // Sin emisor o cliente configurado no se puede autorizar: se falla cerrado.
  if (!issuer || !clientId) return null;

  try {
    const { payload } = await jwtVerify(token, resolverJwks(jwksUrl), {
      issuer,
      algorithms: [...ALGORITMOS],
      clockTolerance: 5,
    });

    if (payload.azp !== clientId) return null;

    const idConductor = payload.id_conductor;
    if (!esUuid(idConductor)) return null;

    const roles = rolesDelPayload(payload);
    if (!ROLES_CONDUCTOR.some((rol) => roles.includes(rol))) return null;

    return { idConductor, token, roles };
  } catch {
    return null;
  }
}
