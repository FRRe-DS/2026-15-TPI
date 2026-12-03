import { leerIdConductor, leerPayloadToken, tieneRolConductor } from "./jwt";
import { ErrorAutenticacion, pedirTokenConPassword, type ConfigKeycloak } from "./keycloak";

export { leerIdConductor, leerPayloadToken, leerRolesRealm, tieneRolConductor } from "./jwt";
export type { ConfigKeycloak } from "./keycloak";

export const NOMBRE_COOKIE_SESION = "sesion_m3";

export interface SesionIniciada {
  accessToken: string;
  expiresIn: number;
  idConductor: string;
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
  const { accessToken, expiresIn } = await pedirTokenConPassword(usuario, password, config);
  const idConductor = leerIdConductor(accessToken);
  if (idConductor === null) {
    throw new ErrorAutenticacion("La cuenta no corresponde a un conductor");
  }

  if (!tieneRolConductor(accessToken)) {
    throw new ErrorAutenticacion(
      "La cuenta no tiene el rol CONDUCTOR requerido para iniciar sesión."
    );
  }

  return { accessToken, expiresIn, idConductor };
}