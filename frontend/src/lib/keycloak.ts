import "server-only";

export class ErrorAutenticacion extends Error {
  constructor(mensaje: string) {
    super(mensaje);
    this.name = "ErrorAutenticacion";
  }
}

export interface ConfigKeycloak {
  keycloakUrl?: string;
  realm?: string;
  clientId?: string;
  clientSecret?: string;
}

export function pedirTokenKeycloak(
  url: string,
  realm: string,
  cuerpo: URLSearchParams,
  opciones: Pick<RequestInit, "signal" | "cache"> = {},
): Promise<Response> {
  return fetch(`${url}/realms/${realm}/protocol/openid-connect/token`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: cuerpo.toString(),
    ...opciones,
  });
}

export async function leerDetalleErrorKeycloak(response: Response): Promise<string> {
  try {
    const datos = await response.json();
    if (typeof datos?.error_description === "string" && datos.error_description) return datos.error_description;
    if (typeof datos?.error === "string" && datos.error) return datos.error;
  } catch {
    // Se conserva el texto del estado HTTP.
  }
  return response.statusText;
}

export async function pedirTokenConPassword(
  username: string,
  password: string,
  config: ConfigKeycloak = {},
): Promise<{ accessToken: string; expiresIn: number }> {
  const url = (config.keycloakUrl ?? process.env.KEYCLOAK_URL ?? "http://localhost:8081").replace(/\/$/, "");
  const realm = config.realm ?? process.env.KEYCLOAK_REALM ?? "m3";
  const clientId = config.clientId ?? process.env.KEYCLOAK_CLIENT_ID ?? "";
  const clientSecret = config.clientSecret ?? process.env.KEYCLOAK_CLIENT_SECRET ?? "";
  if (!clientId.trim()) {
    throw new ErrorAutenticacion("Falta configurar el cliente de Keycloak.");
  }

  // El realm compartido usa el cliente confidencial `m3-bff` para este login
  // server-side; `m3-front` (Authorization Code + PKCE S256) no se usa acá.
  // El cliente local `m3-api` también lleva secreto. Se omite el campo cuando
  // está vacío para no enviar un secreto vacío.
  const cuerpo = new URLSearchParams({ grant_type: "password", client_id: clientId, username, password });
  if (clientSecret.trim()) cuerpo.set("client_secret", clientSecret);

  let response: Response;
  try {
    response = await pedirTokenKeycloak(url, realm, cuerpo);
  } catch (error: unknown) {
    const mensaje = error instanceof Error ? error.message : String(error);
    throw new ErrorAutenticacion(`Error al conectar con el servidor de autenticación: ${mensaje}`);
  }

  if (!response.ok) {
    const detalle = await leerDetalleErrorKeycloak(response);
    throw new ErrorAutenticacion(`Error en autenticación (${response.status}): ${detalle}`);
  }

  const datos = await response.json();
  if (typeof datos?.access_token !== "string" || !datos.access_token) {
    throw new ErrorAutenticacion("La respuesta de autenticación no contiene access_token");
  }

  const expiresIn = typeof datos.expires_in === "number" ? datos.expires_in : 60;
  return { accessToken: datos.access_token, expiresIn };
}
