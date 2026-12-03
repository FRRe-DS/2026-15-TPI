import { pedirTokenConPassword, type ConfigKeycloak } from "./keycloak";

export { ErrorAutenticacion } from "./keycloak";

interface TokenCache {
  accessToken: string;
  expiresAt: number;
}

let cache: TokenCache | null = null;

export function limpiarCacheToken(): void {
  cache = null;
}

export interface ObtenerTokenOpciones extends ConfigKeycloak {
  username?: string;
  password?: string;
}

export async function obtenerToken(opciones?: ObtenerTokenOpciones): Promise<string> {
  const now = Date.now();
  if (cache && now < cache.expiresAt) {
    return cache.accessToken;
  }

  const username = opciones?.username ?? process.env.TEST_USER ?? "";
  const password = opciones?.password ?? process.env.TEST_PASSWORD ?? "";
  const { accessToken, expiresIn } = await pedirTokenConPassword(username, password, opciones);

  // Margen de seguridad para expiración
  const bufferMs = Math.min(2000, (expiresIn * 1000) / 4);

  cache = {
    accessToken,
    expiresAt: now + expiresIn * 1000 - bufferMs,
  };

  return accessToken;
}
