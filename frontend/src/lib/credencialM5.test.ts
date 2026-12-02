import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/dist/compiled/server-only", () => ({}));

import { ErrorApi } from "./api";
import {
  limpiarCacheCredencialM5,
  obtenerCredencialM5,
} from "./credencialM5";

function crearToken(payload: Record<string, unknown>): string {
  const parte = (objeto: unknown) =>
    Buffer.from(JSON.stringify(objeto)).toString("base64url");
  return `${parte({ alg: "none", typ: "JWT" })}.${parte(payload)}.firma`;
}

const tokenDeServicio = () =>
  crearToken({
    aud: ["account", "grupo-13"],
    realm_access: { roles: ["SERVICIO"] },
    exp: Math.floor(Date.now() / 1000) + 300,
  });

function simularKeycloak(status: number, cuerpo: unknown) {
  const fetchSimulado = vi.fn().mockResolvedValue({
    ok: status >= 200 && status < 300,
    status,
    statusText: "",
    json: async () => cuerpo,
  });
  vi.stubGlobal("fetch", fetchSimulado);
  return fetchSimulado;
}

describe("obtenerCredencialM5", () => {
  beforeEach(() => {
    limpiarCacheCredencialM5();
    vi.stubEnv("M5_KEYCLOAK_URL", "http://keycloak.test:8080");
    vi.stubEnv("M5_KEYCLOAK_REALM", "ds-2026-realm");
    vi.stubEnv("M5_CLIENT_ID", "grupo-02");
    vi.stubEnv("M5_CLIENT_SECRET", "secreto-de-servicio");
    vi.stubEnv("M5_AUDIENCE", "grupo-13");
    vi.stubEnv("M5_API_URL", "http://m5.test/api/v1");
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it("pide un token client_credentials con el cliente de servicio confirmado", async () => {
    const fetchSimulado = simularKeycloak(200, {
      access_token: tokenDeServicio(),
      expires_in: 300,
    });

    const credencial = await obtenerCredencialM5();

    expect(credencial).toEqual({
      token: expect.any(String),
      apiUrl: "http://m5.test/api/v1",
    });

    const [url, init] = fetchSimulado.mock.calls[0];
    expect(url).toBe(
      "http://keycloak.test:8080/realms/ds-2026-realm/protocol/openid-connect/token"
    );
    expect((init as RequestInit).method).toBe("POST");
    const cuerpo = new URLSearchParams((init as RequestInit).body as string);
    expect(cuerpo.get("grant_type")).toBe("client_credentials");
    expect(cuerpo.get("client_id")).toBe("grupo-02");
    expect(cuerpo.get("client_secret")).toBe("secreto-de-servicio");
  });

  it("usa KEYCLOAK_URL cuando M5_KEYCLOAK_URL está vacío", async () => {
    vi.stubEnv("M5_KEYCLOAK_URL", "");
    vi.stubEnv("KEYCLOAK_URL", "http://keycloak.local:8081");
    const fetchSimulado = simularKeycloak(200, {
      access_token: tokenDeServicio(),
      expires_in: 300,
    });

    await obtenerCredencialM5();

    const [url] = fetchSimulado.mock.calls[0];
    expect(url).toBe(
      "http://keycloak.local:8081/realms/ds-2026-realm/protocol/openid-connect/token"
    );
  });

  it("reutiliza el token de servicio hasta su vencimiento", async () => {
    const fetchSimulado = simularKeycloak(200, {
      access_token: tokenDeServicio(),
      expires_in: 300,
    });

    const primera = await obtenerCredencialM5();
    const segunda = await obtenerCredencialM5();

    expect(segunda.token).toBe(primera.token);
    expect(fetchSimulado).toHaveBeenCalledTimes(1);
  });

  it("no consulta Keycloak si falta el secreto de servicio", async () => {
    vi.stubEnv("M5_CLIENT_SECRET", "");
    const fetchSimulado = simularKeycloak(200, {});

    await expect(obtenerCredencialM5()).rejects.toMatchObject({
      status: 503,
      codigo: "M5_NO_CONFIGURADO",
    });
    expect(fetchSimulado).not.toHaveBeenCalled();
  });

  it("rechaza un token sin la audiencia grupo-13", async () => {
    simularKeycloak(200, {
      access_token: crearToken({
        aud: ["account"],
        realm_access: { roles: ["SERVICIO"] },
        exp: Math.floor(Date.now() / 1000) + 300,
      }),
      expires_in: 300,
    });

    await expect(obtenerCredencialM5()).rejects.toMatchObject({
      status: 502,
      codigo: "M5_TOKEN_INVALIDO",
    });
  });

  it("rechaza un token sin el rol SERVICIO", async () => {
    simularKeycloak(200, {
      access_token: crearToken({
        aud: ["grupo-13"],
        realm_access: { roles: ["CONDUCTOR"] },
        exp: Math.floor(Date.now() / 1000) + 300,
      }),
      expires_in: 300,
    });

    await expect(obtenerCredencialM5()).rejects.toMatchObject({
      status: 502,
      codigo: "M5_TOKEN_INVALIDO",
    });
  });

  it("no expone el secreto si Keycloak rechaza la credencial", async () => {
    simularKeycloak(401, {
      error: "unauthorized_client",
      error_description: "Invalid client or Invalid client credentials",
    });

    const error = await obtenerCredencialM5().catch((e: unknown) => e);

    expect(error).toBeInstanceOf(ErrorApi);
    expect((error as Error).message).not.toContain("secreto-de-servicio");
    expect((error as ErrorApi).codigo).toBe("M5_CREDENCIAL_FALLIDA");
  });
});
