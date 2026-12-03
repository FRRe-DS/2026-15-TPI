import { afterEach, describe, expect, it, vi } from "vitest";
import { obtenerCredencialM6 } from "./credencialM6";
import { uid } from "../mocks/ids.mock";

function crearToken(payload: Record<string, unknown>): string {
  const parte = (objeto: unknown) =>
    Buffer.from(JSON.stringify(objeto)).toString("base64url");
  return `${parte({ alg: "none", typ: "JWT" })}.${parte(payload)}.firma`;
}

const tokenConductor = (payload: Record<string, unknown> = {}) =>
  crearToken({
    id_conductor: uid(1),
    realm_access: { roles: ["CONDUCTOR"] },
    exp: Math.floor(Date.now() / 1000) + 300,
    ...payload,
  });

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetAllMocks();
});
describe("obtenerCredencialM6", () => {
  it("reutiliza el token de la sesión solo con rol CONDUCTOR e id_conductor", () => {
    const token = tokenConductor();
    vi.stubEnv("M6_API_URL", "http://m6.test/api/v1");

    expect(obtenerCredencialM6(token)).toEqual({
      token,
      apiUrl: "http://m6.test/api/v1",
    });
  });

  it("acepta el rol conductor en minúsculas del realm local de M3", () => {
    const token = tokenConductor({
      realm_access: { roles: ["conductor"] },
    });

    expect(obtenerCredencialM6(token).token).toBe(token);
  });

  it("rechaza una sesión sin rol CONDUCTOR", () => {
    const token = tokenConductor({
      realm_access: { roles: ["SERVICIO"] },
    });

    expect(() => obtenerCredencialM6(token)).toThrow(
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

    expect(() => obtenerCredencialM6(token)).toThrow(
      expect.objectContaining({
        status: 403,
        codigo: "M6_ID_CONDUCTOR_INVALIDO",
      })
    );
  });

  it("rechaza un token vacío antes de llamar a M6", () => {
    expect(() => obtenerCredencialM6("")).toThrow(
      expect.objectContaining({
        status: 401,
        codigo: "TOKEN_REQUERIDO",
      })
    );
  });
});
