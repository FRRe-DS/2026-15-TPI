import { afterEach, describe, expect, it, vi } from "vitest";
import {
  responderOferta,
  responderOfertaM5,
  type CuerpoRespuestaOferta,
} from "./api.m5";
import { uid } from "../mocks/ids.mock";

const M5 = "http://m5.test";
const opciones = { apiUrl: M5, token: "token-m5" };

const cuerpo: CuerpoRespuestaOferta = {
  solicitud_id: uid(340),
  oferta_id: uid(341),
  conductor_id: uid(15),
  respuesta: "aceptado",
};

function simularRespuesta(status: number, cuerpoRespuesta: unknown) {
  const fetchSimulado = vi.fn().mockResolvedValue({
    ok: status >= 200 && status < 300,
    status,
    statusText: "",
    json: async () => cuerpoRespuesta,
  });
  vi.stubGlobal("fetch", fetchSimulado);
  return fetchSimulado;
}

function primeraLlamada(fetchSimulado: ReturnType<typeof simularRespuesta>) {
  const [url, init] = fetchSimulado.mock.calls[0];
  return { url: new URL(url as string), init: init as RequestInit };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("responderOferta (M5)", () => {
  it("hace POST a /ofertas/{oferta_id}/responder con el cuerpo y el token explícito", async () => {
    const fetchSimulado = simularRespuesta(200, { repetida: false });

    const resultado = await responderOferta(cuerpo, opciones);

    const { url, init } = primeraLlamada(fetchSimulado);
    expect(url.origin).toBe(M5);
    expect(url.pathname).toBe(`/ofertas/${cuerpo.oferta_id}/responder`);
    expect(init.method).toBe("POST");

    const headers = new Headers(init.headers);
    expect(headers.get("Authorization")).toBe("Bearer token-m5");
    expect(headers.get("Accept")).toBe("application/json");
    expect(headers.get("Content-Type")).toBe("application/json");

    expect(JSON.parse(init.body as string)).toEqual(cuerpo);
    expect(resultado).toEqual({ repetida: false });
  });

  it("normaliza la barra final de la URL base de M5", async () => {
    const fetchSimulado = simularRespuesta(200, { repetida: true });

    await responderOferta(cuerpo, { ...opciones, apiUrl: `${M5}/` });

    const { url } = primeraLlamada(fetchSimulado);
    expect(url.pathname).toBe(`/ofertas/${cuerpo.oferta_id}/responder`);
  });

  it.each([false, true])("devuelve repetida=%s ante un 200", async (repetida) => {
    simularRespuesta(200, { repetida });

    await expect(responderOferta(cuerpo, opciones)).resolves.toEqual({ repetida });
  });

  it("expone el alias responderOfertaM5 para el llamador del BFF", async () => {
    simularRespuesta(200, { repetida: false });

    await expect(responderOfertaM5(cuerpo, opciones)).resolves.toEqual({
      repetida: false,
    });
  });

  it.each([400, 401, 403, 404, 409, 410, 429, 503])(
    "convierte el status %i en ErrorApi conservando status, código y mensaje",
    async (status) => {
      simularRespuesta(status, {
        codigo: "CODIGO_M5",
        mensaje: "Error de prueba de M5",
      });

      await expect(responderOferta(cuerpo, opciones)).rejects.toMatchObject({
        name: "ErrorApi",
        status,
        codigo: "CODIGO_M5",
        message: "Error de prueba de M5",
      });
    }
  );

  it("lanza ErrorApi con status 0 si falla la conexión", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("sin red")));

    await expect(responderOferta(cuerpo, opciones)).rejects.toMatchObject({
      name: "ErrorApi",
      status: 0,
    });
  });

  it.each([
    ["oferta_id", "../ofertas/x"],
    ["solicitud_id", "340"],
    ["conductor_id", ""],
  ] as const)(
    "no llama a M5 si %s no es un UUID",
    async (campo, valor) => {
      const fetchSimulado = simularRespuesta(200, { repetida: false });

      await expect(
        responderOferta({ ...cuerpo, [campo]: valor }, opciones)
      ).rejects.toMatchObject({
        name: "ErrorApi",
        status: 400,
        codigo: "ID_INVALIDO",
      });
      expect(fetchSimulado).not.toHaveBeenCalled();
    }
  );

  it("no llama a M5 si la respuesta no es aceptado ni rechazado", async () => {
    const fetchSimulado = simularRespuesta(200, { repetida: false });

    await expect(
      responderOferta(
        { ...cuerpo, respuesta: "quizas" as CuerpoRespuestaOferta["respuesta"] },
        opciones
      )
    ).rejects.toMatchObject({
      name: "ErrorApi",
      status: 400,
      codigo: "RESPUESTA_INVALIDA",
    });
    expect(fetchSimulado).not.toHaveBeenCalled();
  });

  it("no llama a M5 si falta el token explícito", async () => {
    const fetchSimulado = simularRespuesta(200, { repetida: false });

    await expect(
      responderOferta(cuerpo, { ...opciones, token: "" })
    ).rejects.toMatchObject({
      name: "ErrorApi",
      status: 401,
      codigo: "TOKEN_REQUERIDO",
    });
    expect(fetchSimulado).not.toHaveBeenCalled();
  });

  it("no llama a M5 si falta la URL configurada", async () => {
    const fetchSimulado = simularRespuesta(200, { repetida: false });

    await expect(
      responderOferta(cuerpo, { token: "token-m5", apiUrl: "" })
    ).rejects.toMatchObject({
      name: "ErrorApi",
      status: 0,
      codigo: "M5_NO_CONFIGURADO",
    });
    expect(fetchSimulado).not.toHaveBeenCalled();
  });
});
