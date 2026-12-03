import {
  SignJWT,
  exportJWK,
  generateKeyPair,
  type JSONWebKeySet,
  type JWK,
} from "jose";

/**
 * Utilidades solo para tests: genera un par RSA y firma tokens con el mismo
 * formato que Keycloak. No se usa en runtime.
 */

export const ISSUER_PRUEBA = "http://keycloak.test/realms/m3";
export const CLIENTE_PRUEBA = "m3-api";

type ParClaves = Awaited<ReturnType<typeof generateKeyPair>>;

let par: ParClaves | null = null;
let jwkPublica: JWK | null = null;

async function prepararClaves(): Promise<{ par: ParClaves; jwk: JWK }> {
  if (!par || !jwkPublica) {
    par = await generateKeyPair("RS256");
    jwkPublica = {
      ...(await exportJWK(par.publicKey)),
      kid: "clave-de-prueba",
      alg: "RS256",
      use: "sig",
    };
  }
  return { par, jwk: jwkPublica };
}

export async function jwksDePrueba(): Promise<JSONWebKeySet> {
  const { jwk } = await prepararClaves();
  return { keys: [jwk] };
}

export interface OpcionesTokenPrueba {
  issuer?: string;
  exp?: string | number;
  azp?: string;
}

export async function firmarTokenDePrueba(
  payload: Record<string, unknown>,
  opciones: OpcionesTokenPrueba = {},
): Promise<string> {
  const { par: claves } = await prepararClaves();
  const cuerpo = opciones.azp ? { ...payload, azp: opciones.azp } : payload;
  return await new SignJWT(cuerpo)
    .setProtectedHeader({ alg: "RS256", kid: "clave-de-prueba" })
    .setIssuer(opciones.issuer ?? ISSUER_PRUEBA)
    .setIssuedAt()
    .setExpirationTime(opciones.exp ?? "5m")
    .sign(claves.privateKey);
}
