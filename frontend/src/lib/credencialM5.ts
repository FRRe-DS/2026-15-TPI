import "next/dist/compiled/server-only";

import { ErrorApi } from "./api";
import { leerPayloadToken, leerRolesRealm } from "./sesion";

/** Cliente de servicio confirmado por M5 para M3 (repositorio Grupo 15). */
const CLIENTE_POR_DEFECTO = "grupo-15";
/** Audiencia que exige M5 en el token de servicio. */
const AUDIENCIA_POR_DEFECTO = "grupo-13";
/** Realm compartido publicado por M1. */
const REALM_POR_DEFECTO = "ds-2026-realm";
/** Rol que M5 exige dentro de `realm_access.roles`. */
const ROL_SERVICIO_M5 = "SERVICIO";
const TIEMPO_LIMITE_MS = 10_000;

export interface CredencialM5 {
  /** Token de servicio ya autorizado. Nunca se envía al navegador. */
  token: string;
  /** URL base opcional de M5 en el servidor; por defecto `M5_API_URL`. */
  apiUrl?: string;
}

export interface ConfigCredencialM5 {
  keycloakUrl?: string;
  realm?: string;
  clientId?: string;
  clientSecret?: string;
  audience?: string;
  apiUrl?: string;
}

interface CacheCredencialM5 {
  clave: string;
  token: string;
  expiraEn: number;
}

let cache: CacheCredencialM5 | null = null;

/** Solo para pruebas: descarta el token de servicio en caché. */
export function limpiarCacheCredencialM5(): void {
  cache = null;
}

function errorConfiguracion(mensaje: string): ErrorApi {
  return new ErrorApi(503, mensaje, "M5_NO_CONFIGURADO");
}

function resolverConfiguracion(config: ConfigCredencialM5) {
  // #163.7: sin fallback a KEYCLOAK_URL. Ese valor apunta al Keycloak local de
  // M3, y mandarle el secreto de servicio de `grupo-15` (realm compartido) a
  // otro emisor filtra la credencial al servidor y a los logs equivocados.
  const keycloakUrl = (
    config.keycloakUrl?.trim() ||
    process.env.M5_KEYCLOAK_URL?.trim() ||
    ""
  ).replace(/\/+$/, "");
  if (!keycloakUrl) {
    throw errorConfiguracion(
      "Falta configurar M5_KEYCLOAK_URL (explícito) para obtener la credencial de M5."
    );
  }

  const realm = (
    config.realm?.trim() ||
    process.env.M5_KEYCLOAK_REALM?.trim() ||
    REALM_POR_DEFECTO
  ).trim();
  const clientId = (
    config.clientId?.trim() ||
    process.env.M5_CLIENT_ID?.trim() ||
    CLIENTE_POR_DEFECTO
  ).trim();
  const clientSecret = config.clientSecret ?? process.env.M5_CLIENT_SECRET ?? "";
  const audience = (
    config.audience?.trim() ||
    process.env.M5_AUDIENCE?.trim() ||
    AUDIENCIA_POR_DEFECTO
  ).trim();

  if (!realm || !clientId || !audience) {
    throw errorConfiguracion(
      "Faltan M5_KEYCLOAK_REALM, M5_CLIENT_ID o M5_AUDIENCE para obtener la credencial de M5."
    );
  }
  if (!clientSecret.trim()) {
    throw errorConfiguracion(
      "Falta configurar M5_CLIENT_SECRET con la credencial de servicio de grupo-15."
    );
  }

  return { keycloakUrl, realm, clientId, clientSecret, audience };
}

function resolverApiUrl(config: ConfigCredencialM5): string | undefined {
  return config.apiUrl?.trim() || process.env.M5_API_URL?.trim() || undefined;
}

function audienciasDelToken(token: string): string[] {
  const aud = leerPayloadToken(token)?.aud;
  if (typeof aud === "string") return [aud];
  if (!Array.isArray(aud)) return [];
  return aud.filter((valor): valor is string => typeof valor === "string");
}

/**
 * Verifica que el token emitido por Keycloak sea el de servicio confirmado por
 * M5. No valida la firma: el token se acaba de obtener del emisor configurado.
 */
function validarTokenServicio(
  token: string,
  audiencia: string
): void {
  const roles = leerRolesRealm(token) ?? [];
  if (!audienciasDelToken(token).includes(audiencia) || !roles.includes(ROL_SERVICIO_M5)) {
    throw new ErrorApi(
      502,
      `Keycloak no emitió la credencial de servicio de M5 con audience ${audiencia} y rol ${ROL_SERVICIO_M5}.`,
      "M5_TOKEN_INVALIDO"
    );
  }
}

async function pedirToken(
  keycloakUrl: string,
  realm: string,
  clientId: string,
  clientSecret: string
): Promise<{ token: string; expiresIn: number }> {
  const endpoint = `${keycloakUrl}/realms/${realm}/protocol/openid-connect/token`;
  const cuerpo = new URLSearchParams({
    grant_type: "client_credentials",
    client_id: clientId,
    client_secret: clientSecret,
  });

  const controlador = new AbortController();
  const temporizador = setTimeout(() => controlador.abort(), TIEMPO_LIMITE_MS);

  let response: Response;
  try {
    response = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: cuerpo.toString(),
      signal: controlador.signal,
      cache: "no-store",
    });
  } catch (error: unknown) {
    if (controlador.signal.aborted) {
      throw new ErrorApi(
        503,
        "Keycloak no respondió dentro del tiempo límite al pedir la credencial de M5.",
        "M5_CREDENCIAL_TIEMPO_AGOTADO"
      );
    }
    const mensaje = error instanceof Error ? error.message : String(error);
    throw new ErrorApi(
      503,
      `No se pudo conectar con Keycloak para obtener la credencial de M5: ${mensaje}`,
      "M5_CREDENCIAL_FALLIDA"
    );
  } finally {
    clearTimeout(temporizador);
  }

  if (!response.ok) {
    let detalle = response.statusText;
    try {
      const datos = (await response.json()) as {
        error?: unknown;
        error_description?: unknown;
      };
      if (typeof datos.error_description === "string") detalle = datos.error_description;
      else if (typeof datos.error === "string") detalle = datos.error;
    } catch {
      // Se conserva el estado HTTP.
    }
    throw new ErrorApi(
      503,
      `No se pudo obtener la credencial de servicio de M5 (${response.status}): ${detalle}`,
      "M5_CREDENCIAL_FALLIDA"
    );
  }

  let datos: { access_token?: unknown; expires_in?: unknown };
  try {
    datos = (await response.json()) as typeof datos;
  } catch {
    throw new ErrorApi(
      502,
      "Keycloak devolvió una respuesta inválida al pedir la credencial de M5.",
      "M5_RESPUESTA_INVALIDA"
    );
  }

  if (typeof datos.access_token !== "string" || !datos.access_token.trim()) {
    throw new ErrorApi(
      502,
      "Keycloak no devolvió un access_token para la credencial de M5.",
      "M5_RESPUESTA_INVALIDA"
    );
  }

  const expiresIn =
    typeof datos.expires_in === "number" && datos.expires_in > 0
      ? datos.expires_in
      : 60;

  return { token: datos.access_token, expiresIn };
}

/**
 * Punto único de resolución de la credencial server-side de M5.
 *
 * Obtiene un token con `client_credentials` usando el cliente de servicio
 * confirmado (`grupo-15`), valida la audiencia `grupo-13` y el rol `SERVICIO`,
 * y lo devuelve al BFF. Las credenciales se leen solo de variables server-only.
 */
export async function obtenerCredencialM5(
  config: ConfigCredencialM5 = {}
): Promise<CredencialM5> {
  const { keycloakUrl, realm, clientId, clientSecret, audience } =
    resolverConfiguracion(config);
  const clave = `${keycloakUrl}|${realm}|${clientId}|${audience}`;
  const ahora = Date.now();

  if (cache && cache.clave === clave && ahora < cache.expiraEn) {
    return { token: cache.token, apiUrl: resolverApiUrl(config) };
  }

  const { token, expiresIn } = await pedirToken(
    keycloakUrl,
    realm,
    clientId,
    clientSecret
  );
  validarTokenServicio(token, audience);

  const margenMs = Math.min(2000, (expiresIn * 1000) / 4);
  cache = {
    clave,
    token,
    expiraEn: ahora + expiresIn * 1000 - margenMs,
  };

  return { token, apiUrl: resolverApiUrl(config) };
}
