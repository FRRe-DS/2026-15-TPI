import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("next/dist/compiled/server-only", () => ({}));

import {
  obtenerCredencialM6,
  verificarOfertaAceptadaM5,
} from "./credencialM6";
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

  it("rechaza una sesión sin rol CONDUCTOR", () => {
    const token = tokenConductor({ realm_access: { roles: ["SERVICIO"] } });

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

describe("verificarOfertaAceptadaM5", () => {
  it("bloquea la correlación real mientras T002 no permita verificar la aceptación", async () => {
    await expect(
      verificarOfertaAceptadaM5(
        "00000000-0000-4000-8000-000000000101",
        "00000000-0000-4000-8000-000000000001",
      ),
    ).rejects.toMatchObject({
      status: 501,
      codigo: "ACEPTACION_NO_VERIFICABLE",
    });
  });
});
