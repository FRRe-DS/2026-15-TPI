import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { obtenerCredencialM6 } from "./credencialM6";
import type { SesionVerificada } from "./sesion-verificada";
import { uid } from "../mocks/ids.mock";

function crearToken(payload: Record<string, unknown>): string {
  const parte = (objeto: unknown) =>
    Buffer.from(JSON.stringify(objeto)).toString("base64url");
  return `${parte({ alg: "none", typ: "JWT" })}.${parte(payload)}.firma`;
}

/** Construye el objeto que `verificarSesion` ya habría validado. */
function sesionDe(
  token: string,
  overrides: Partial<SesionVerificada> = {},
): SesionVerificada {
  if (!token) return { token, idConductor: "", roles: [], ...overrides };
  const payload = JSON.parse(
    Buffer.from(token.split(".")[1], "base64url").toString("utf8"),
  ) as Record<string, unknown>;
  const realmAccess = payload.realm_access as { roles?: unknown } | undefined;
  const roles = Array.isArray(realmAccess?.roles)
    ? realmAccess.roles.filter((rol): rol is string => typeof rol === "string")
    : [];
  const idConductor =
    typeof payload.id_conductor === "string" ? payload.id_conductor : "";
  return { token, idConductor, roles, ...overrides };
}

const ISSUER = "http://keycloak.test/realms/m3";
const AUDIENCIA_M6 = "m3-bff";

const tokenConductor = (payload: Record<string, unknown> = {}) =>
  crearToken({
    id_conductor: uid(1),
    realm_access: { roles: ["CONDUCTOR"] },
    iss: ISSUER,
    azp: AUDIENCIA_M6,
    exp: Math.floor(Date.now() / 1000) + 300,
    ...payload,
  });

beforeEach(() => {
  vi.stubEnv("KEYCLOAK_ISSUER", ISSUER);
  vi.stubEnv("M6_AUDIENCE", AUDIENCIA_M6);
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetAllMocks();
});

describe("obtenerCredencialM6", () => {
  it("reutiliza el token de la sesión solo con rol CONDUCTOR e id_conductor", () => {
    const token = tokenConductor();
    vi.stubEnv("M6_API_URL", "http://m6.test/api/v1");

    expect(obtenerCredencialM6(sesionDe(token))).toEqual({
      token,
      apiUrl: "http://m6.test/api/v1",
    });
  });

  it("rechaza un token de otro emisor (#163.4)", () => {
    const token = tokenConductor({ iss: "http://otro.test/realms/m3" });

    expect(() => obtenerCredencialM6(sesionDe(token))).toThrow(
      expect.objectContaining({
        status: 403,
        codigo: "M6_EMISOR_INVALIDO",
      })
    );
  });

  it("rechaza un token que no está dirigido a M6 (#163.4)", () => {
    const token = tokenConductor({ azp: "otro-cliente", aud: ["account"] });

    expect(() => obtenerCredencialM6(sesionDe(token))).toThrow(
      expect.objectContaining({
        status: 403,
        codigo: "M6_AUDIENCIA_INVALIDA",
      })
    );
  });

  it("acepta la audiencia cuando viene en aud aunque azp sea otro", () => {
    const token = tokenConductor({ azp: "m3-api", aud: [AUDIENCIA_M6] });

    expect(obtenerCredencialM6(sesionDe(token)).token).toBe(token);
  });

  it("falla cerrado si no se configuró M6_AUDIENCE (#163.4)", () => {
    vi.stubEnv("M6_AUDIENCE", "");

    expect(() => obtenerCredencialM6(sesionDe(tokenConductor()))).toThrow(
      expect.objectContaining({
        status: 503,
        codigo: "M6_AUDIENCIA_NO_CONFIGURADA",
      })
    );
  });

  it("acepta el rol en minúsculas del realm local", () => {
    const token = tokenConductor({
      realm_access: { roles: ["conductor"] },
    });

    expect(obtenerCredencialM6(sesionDe(token)).token).toBe(token);
  });

  it("rechaza una sesión sin rol CONDUCTOR", () => {
    const token = tokenConductor({
      realm_access: { roles: ["SERVICIO"] },
    });

    expect(() => obtenerCredencialM6(sesionDe(token))).toThrow(
      expect.objectContaining({
        status: 403,
        codigo: "M6_ROL_NO_AUTORIZADO",
      })
    );
  });

  it("rechaza una sesión sin id_conductor y no usa sub como reemplazo", () => {
    const token = crearToken({
      sub: uid(9),
      realm_access: { roles: ["CONDUCTOR"] },
      exp: Math.floor(Date.now() / 1000) + 300,
    });

    expect(() => obtenerCredencialM6(sesionDe(token))).toThrow(
      expect.objectContaining({
        status: 403,
        codigo: "M6_ID_CONDUCTOR_INVALIDO",
      })
    );
  });

  it("rechaza un token vacío antes de llamar a M6", () => {
    expect(() => obtenerCredencialM6(sesionDe(""))).toThrow(
      expect.objectContaining({
        status: 401,
        codigo: "TOKEN_REQUERIDO",
      })
    );
  });

  it("rechaza una sesión verificada que no corresponde al token (SEC-1)", () => {
    const token = tokenConductor();

    expect(() =>
      obtenerCredencialM6(sesionDe(token, { idConductor: uid(9) }))
    ).toThrow(
      expect.objectContaining({
        status: 403,
        codigo: "M6_SESION_INCONSISTENTE",
      })
    );
  });
});
