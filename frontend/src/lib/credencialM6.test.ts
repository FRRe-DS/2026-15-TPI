import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/dist/compiled/server-only", () => ({}));

import {
  obtenerCredencialM6,
  verificarOfertaAceptadaM5,
} from "./credencialM6";
import { uid } from "../mocks/ids.mock";
import { obtenerCredencialM5 } from "./credencialM5";
import { consultarOfertaAceptadaM5 } from "./api.m5";

vi.mock("./credencialM5", () => ({
  obtenerCredencialM5: vi.fn(),
}));

vi.mock("./api.m5", () => ({
  consultarOfertaAceptadaM5: vi.fn(),
}));
function crearToken(payload: Record<string, unknown>): string {
  const parte = (objeto: unknown) =>
    Buffer.from(JSON.stringify(objeto)).toString("base64url");
  return `${parte({ alg: "none", typ: "JWT" })}.${parte(payload)}.firma`;
}

const ISSUER = "http://keycloak.test/realms/m3";
const AUDIENCIA_M6 = "m6-api";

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

    expect(obtenerCredencialM6(token)).toEqual({
      token,
      apiUrl: "http://m6.test/api/v1",
    });
  });

  it("rechaza un token de otro emisor (#163.4)", () => {
    const token = tokenConductor({ iss: "http://otro.test/realms/m3" });

    expect(() => obtenerCredencialM6(token)).toThrow(
      expect.objectContaining({
        status: 403,
        codigo: "M6_EMISOR_INVALIDO",
      })
    );
  });

  it("rechaza un token que no está dirigido a M6 (#163.4)", () => {
    const token = tokenConductor({ azp: "otro-cliente", aud: ["account"] });

    expect(() => obtenerCredencialM6(token)).toThrow(
      expect.objectContaining({
        status: 403,
        codigo: "M6_AUDIENCIA_INVALIDA",
      })
    );
  });

  it("acepta la audiencia cuando viene en aud aunque azp sea otro", () => {
    const token = tokenConductor({ azp: "m3-api", aud: [AUDIENCIA_M6] });

    expect(obtenerCredencialM6(token).token).toBe(token);
  });

  it("falla cerrado si no se configuró M6_AUDIENCE (#163.4)", () => {
    vi.stubEnv("M6_AUDIENCE", "");

    expect(() => obtenerCredencialM6(tokenConductor())).toThrow(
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
describe("verificarOfertaAceptadaM5", () => {
  const ofertaId = uid(101);
  const conductorId = uid(1);
  const solicitudId = uid(102);

  const credencial = {
    token: "token-servicio-m5",
    apiUrl: "http://m5.test/api/v1",
  };

  it("verifica la oferta aceptada utilizando la credencial de M5", async () => {
    vi.mocked(obtenerCredencialM5).mockResolvedValue(credencial);

    vi.mocked(consultarOfertaAceptadaM5).mockResolvedValue({
      oferta_id: ofertaId,
      solicitud_id: solicitudId,
      conductor_id: conductorId,
      estado: "aceptada",
    });

    await expect(
      verificarOfertaAceptadaM5(ofertaId, conductorId)
    ).resolves.toEqual({
      oferta_id: ofertaId,
      solicitud_id: solicitudId,
      id_conductor: conductorId,
    });

    expect(consultarOfertaAceptadaM5).toHaveBeenCalledWith(
      ofertaId,
      conductorId,
      credencial
    );
  });

  it("devuelve null cuando no existe una oferta aceptada", async () => {
    vi.mocked(obtenerCredencialM5).mockResolvedValue(credencial);
    vi.mocked(consultarOfertaAceptadaM5).mockResolvedValue(null);

    await expect(
      verificarOfertaAceptadaM5(ofertaId, conductorId)
    ).resolves.toBeNull();
  });

  it("no consulta M5 si falla la obtención de credenciales", async () => {
    vi.mocked(obtenerCredencialM5).mockRejectedValue(
      new Error("Credencial no disponible")
    );

    await expect(
      verificarOfertaAceptadaM5(ofertaId, conductorId)
    ).rejects.toThrow("Credencial no disponible");

    expect(consultarOfertaAceptadaM5).not.toHaveBeenCalled();
  });

  it("propaga los errores de consulta de M5", async () => {
    vi.mocked(obtenerCredencialM5).mockResolvedValue(credencial);

    vi.mocked(consultarOfertaAceptadaM5).mockRejectedValue(
      new Error("Acceso denegado")
    );

    await expect(
      verificarOfertaAceptadaM5(ofertaId, conductorId)
    ).rejects.toThrow("Acceso denegado");
  });
});
