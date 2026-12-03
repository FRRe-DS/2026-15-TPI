import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/dist/compiled/server-only", () => ({}));

import {
  configurarJwksLocalParaPruebas,
  verificarSesion,
} from "./sesion-verificada";
import {
  CLIENTE_PRUEBA,
  ISSUER_PRUEBA,
  firmarTokenDePrueba,
  jwksDePrueba,
} from "../mocks/sesionFirmada";
import { uid } from "../mocks/ids.mock";

const CONFIG = {
  issuer: ISSUER_PRUEBA,
  clientId: CLIENTE_PRUEBA,
  jwksUrl: "http://jwks.test/certs",
};

const payloadBase = () => ({
  id_conductor: uid(1),
  realm_access: { roles: ["CONDUCTOR"] },
});

function tokenSinFirma(payload: Record<string, unknown>): string {
  const parte = (objeto: unknown) =>
    Buffer.from(JSON.stringify(objeto)).toString("base64url");
  return `${parte({ alg: "none", typ: "JWT" })}.${parte(payload)}.`;
}

beforeEach(async () => {
  configurarJwksLocalParaPruebas(await jwksDePrueba());
});

afterEach(() => {
  configurarJwksLocalParaPruebas(null);
  vi.unstubAllEnvs();
});

describe("verificarSesion", () => {
  it("acepta un JWT RS256 del emisor y cliente configurados", async () => {
    const token = await firmarTokenDePrueba(payloadBase(), {
      azp: CLIENTE_PRUEBA,
    });

    await expect(verificarSesion(token, CONFIG)).resolves.toEqual({
      idConductor: uid(1),
      token,
      roles: ["CONDUCTOR"],
    });
  });

  it("acepta el rol en minúsculas del realm local", async () => {
    const token = await firmarTokenDePrueba(
      { ...payloadBase(), realm_access: { roles: ["conductor"] } },
      { azp: CLIENTE_PRUEBA },
    );

    expect((await verificarSesion(token, CONFIG))?.roles).toEqual(["conductor"]);
  });

  it("rechaza una cookie alg:none aunque tenga la identidad de la víctima (#163.1)", async () => {
    const token = tokenSinFirma({
      ...payloadBase(),
      iss: ISSUER_PRUEBA,
      azp: CLIENTE_PRUEBA,
      exp: Math.floor(Date.now() / 1000) + 300,
    });

    await expect(verificarSesion(token, CONFIG)).resolves.toBeNull();
  });

  it("rechaza un token de otro emisor", async () => {
    const token = await firmarTokenDePrueba(payloadBase(), {
      issuer: "http://otro.test/realms/m3",
      azp: CLIENTE_PRUEBA,
    });

    await expect(verificarSesion(token, CONFIG)).resolves.toBeNull();
  });

  it("rechaza un token emitido para otro cliente", async () => {
    const token = await firmarTokenDePrueba(payloadBase(), {
      azp: "otro-cliente",
    });

    await expect(verificarSesion(token, CONFIG)).resolves.toBeNull();
  });

  it("rechaza una sesión sin rol de conductor", async () => {
    const token = await firmarTokenDePrueba(
      { ...payloadBase(), realm_access: { roles: ["OPERADOR"] } },
      { azp: CLIENTE_PRUEBA },
    );

    await expect(verificarSesion(token, CONFIG)).resolves.toBeNull();
  });

  it("rechaza un id_conductor que no es UUID", async () => {
    const token = await firmarTokenDePrueba(
      { ...payloadBase(), id_conductor: "no-uuid" },
      { azp: CLIENTE_PRUEBA },
    );

    await expect(verificarSesion(token, CONFIG)).resolves.toBeNull();
  });

  it("rechaza un token vencido", async () => {
    const token = await firmarTokenDePrueba(payloadBase(), {
      azp: CLIENTE_PRUEBA,
      exp: Math.floor(Date.now() / 1000) - 60,
    });

    await expect(verificarSesion(token, CONFIG)).resolves.toBeNull();
  });

  it("falla cerrado si falta el cliente configurado", async () => {
    const token = await firmarTokenDePrueba(payloadBase(), {
      azp: CLIENTE_PRUEBA,
    });

    await expect(
      verificarSesion(token, { issuer: ISSUER_PRUEBA, jwksUrl: CONFIG.jwksUrl }),
    ).resolves.toBeNull();
  });
});
