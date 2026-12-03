import { afterEach, describe, expect, it, vi } from "vitest";
import {
  responderOferta,
  responderOfertaM5,
  consultarOfertaAceptadaM5,
  listarOfertasAceptadasM5,
  type CuerpoRespuestaOferta,
} from "./api.m5";
import { uid } from "../mocks/ids.mock";

const M5_ORIGIN = "http://m5.test";
const M5 = M5_ORIGIN;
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
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("responderOferta (M5)", () => {
  it("hace POST a /api/v1/ofertas/{oferta_id}/responder con el cuerpo y el token explícito", async () => {
    const fetchSimulado = simularRespuesta(200, { repetida: false });

    const resultado = await responderOferta(cuerpo, opciones);

    const { url, init } = primeraLlamada(fetchSimulado);
    expect(url.origin).toBe(M5_ORIGIN);
    expect(url.pathname).toBe(`/api/v1/ofertas/${cuerpo.oferta_id}/responder`);
    expect(init.method).toBe("POST");
    expect(init.signal).toBeInstanceOf(AbortSignal);

    const headers = new Headers(init.headers);
    expect(headers.get("Authorization")).toBe("Bearer token-m5");
    expect(headers.get("Accept")).toBe("application/json");
    expect(headers.get("Content-Type")).toBe("application/json");

    expect(JSON.parse(init.body as string)).toEqual(cuerpo);
    expect(resultado).toEqual({ repetida: false });
  });

  it("envía solo los campos obligatorios del contrato M5", async () => {
    const fetchSimulado = simularRespuesta(200, { repetida: false });
    const cuerpoConCamposExtra = {
      ...cuerpo,
      id_conductor: uid(15),
      campo_inventado: "no debe viajar",
    } as CuerpoRespuestaOferta;

    await responderOferta(cuerpoConCamposExtra, opciones);

    const body = JSON.parse(
      primeraLlamada(fetchSimulado).init.body as string
    ) as Record<string, unknown>;
    expect(body).toEqual(cuerpo);
    expect(body).not.toHaveProperty("id_conductor");
    expect(body).not.toHaveProperty("campo_inventado");
  });

  it("normaliza la barra final de la URL base de M5", async () => {
    const fetchSimulado = simularRespuesta(200, { repetida: true });

    await responderOferta(cuerpo, { ...opciones, apiUrl: `${M5}/` });

    const { url } = primeraLlamada(fetchSimulado);
    expect(url.pathname).toBe(`/api/v1/ofertas/${cuerpo.oferta_id}/responder`);
  });

  it.each(["/API/V1", "/api/v2"])(
    "reconoce un prefijo de versión %s ya presente en la URL base",
    async (prefijo) => {
      const fetchSimulado = simularRespuesta(200, { repetida: false });

      await responderOferta(cuerpo, { ...opciones, apiUrl: `${M5}${prefijo}` });

      const { url } = primeraLlamada(fetchSimulado);
      expect(url.pathname).toBe(`${prefijo}/ofertas/${cuerpo.oferta_id}/responder`);
    }
  );

  it("no duplica /api/v1 si la URL base ya incluye el prefijo", async () => {
    const fetchSimulado = simularRespuesta(200, { repetida: false });

    await responderOferta(cuerpo, { ...opciones, apiUrl: `${M5}/api/v1/` });

    const { url } = primeraLlamada(fetchSimulado);
    expect(url.pathname).toBe(`/api/v1/ofertas/${cuerpo.oferta_id}/responder`);
  });

  it("usa M5_API_URL como URL base server-only cuando no se pasa apiUrl", async () => {
    vi.stubEnv("M5_API_URL", `${M5}/`);
    const fetchSimulado = simularRespuesta(200, { repetida: false });

    await responderOferta(cuerpo, { token: "token-m5" });

    const { url } = primeraLlamada(fetchSimulado);
    expect(url.pathname).toBe(`/api/v1/ofertas/${cuerpo.oferta_id}/responder`);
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

  it.each([
    [400, "documentado"],
    [401, "documentado"],
    [403, "documentado"],
    [404, "documentado"],
    [409, "documentado"],
    [410, "documentado"],
    [429, "defensivo"],
    [503, "defensivo"],
  ] as const)(
    "convierte el status %i en un ErrorM5 %s conservando código y mensaje",
    async (status, origen) => {
      simularRespuesta(status, {
        codigo: "CODIGO_M5",
        mensaje: "Error de prueba de M5",
      });

      await expect(responderOferta(cuerpo, opciones)).rejects.toMatchObject({
        name: "ErrorM5",
        status,
        codigo: "CODIGO_M5",
        origen,
        message: "Error de prueba de M5",
      });
    }
  );

  it("conserva type, codigo y motivo del conflicto 409 de M5", async () => {
    simularRespuesta(409, {
      type: "urn:m5:problema:solicitud-no-disponible",
      title: "Solicitud no disponible",
      status: 409,
      codigo: "solicitud_no_disponible",
      motivo: "ya_asignada",
    });

    await expect(responderOferta(cuerpo, opciones)).rejects.toMatchObject({
      name: "ErrorM5",
      status: 409,
      codigo: "solicitud_no_disponible",
      motivo: "ya_asignada",
      tipo: "urn:m5:problema:solicitud-no-disponible",
      message: "Solicitud no disponible",
    });
  });

  it.each(["ya_asignada", "solicitud_cancelada", "ya_aceptada"] as const)(
    "conserva el 409 %s del contrato M5 1.5.3",
    async (motivo) => {
      simularRespuesta(409, {
        codigo: "solicitud_no_disponible",
        motivo,
        title: "Solicitud no disponible",
      });

      await expect(responderOferta(cuerpo, opciones)).rejects.toMatchObject({
        name: "ErrorM5",
        status: 409,
        codigo: "solicitud_no_disponible",
        motivo,
        origen: "documentado",
      });
    }
  );

  it("conserva el 410 oferta_no_vigente del contrato M5 1.5.3", async () => {
    simularRespuesta(410, {
      codigo: "oferta_no_vigente",
      title: "Oferta no vigente",
    });

    await expect(responderOferta(cuerpo, opciones)).rejects.toMatchObject({
      name: "ErrorM5",
      status: 410,
      codigo: "oferta_no_vigente",
      origen: "documentado",
    });
  });

  it("rechaza un 200 cuyo resultado no incluye repetida booleana", async () => {
    simularRespuesta(200, { repetida: "false" });

    await expect(responderOferta(cuerpo, opciones)).rejects.toMatchObject({
      name: "ErrorM5",
      status: 502,
      codigo: "RESPUESTA_INCONSISTENTE",
      origen: "defensivo",
    });
  });

  it("marca como defensivo un 200 cuyo cuerpo no es JSON", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        statusText: "",
        json: async () => {
          throw new SyntaxError("Unexpected token");
        },
      })
    );

    await expect(responderOferta(cuerpo, opciones)).rejects.toMatchObject({
      status: 502,
      codigo: "RESPUESTA_INCONSISTENTE",
      origen: "defensivo",
    });
  });

  it("marca como incierto un timeout mientras se lee el cuerpo de un 200", async () => {
    vi.useFakeTimers();
    vi.stubGlobal(
      "fetch",
      vi.fn(
        async (_url: string, init?: RequestInit) =>
          ({
            ok: true,
            status: 200,
            statusText: "",
            json: () =>
              new Promise((_resolve, reject) => {
                init?.signal?.addEventListener("abort", () => {
                  reject(new DOMException("Aborted", "AbortError"));
                });
              }),
          }) as unknown as Response
      )
    );

    const solicitud = responderOferta(cuerpo, opciones);
    const resultado = expect(solicitud).rejects.toMatchObject({
      status: 0,
      codigo: "TIEMPO_AGOTADO",
      origen: "incierto",
    });

    await vi.runAllTimersAsync();
    await resultado;
  });

  it("prioriza detail sobre title y mensaje, y toma code si falta codigo", async () => {
    simularRespuesta(403, {
      detail: "Detalle",
      title: "Título",
      mensaje: "Mensaje",
      code: "SIN_PERMISO",
    });

    await expect(responderOferta(cuerpo, opciones)).rejects.toMatchObject({
      message: "Detalle",
      codigo: "SIN_PERMISO",
    });
  });

  it("lanza ErrorM5 con status 0 si falla la conexión", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("sin red")));

    await expect(responderOferta(cuerpo, opciones)).rejects.toMatchObject({
      name: "ErrorM5",
      status: 0,
      codigo: "ERROR_CONEXION",
      origen: "incierto",
    });
  });

  it("aborta y no reintenta si M5 supera el tiempo límite", async () => {
    vi.useFakeTimers();
    const fetchSimulado = vi.fn(
      (_url: string, init?: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => {
            reject(new DOMException("Aborted", "AbortError"));
          });
        })
    );
    vi.stubGlobal("fetch", fetchSimulado);

    const solicitud = responderOferta(cuerpo, opciones);
    const resultado = expect(solicitud).rejects.toMatchObject({
      name: "ErrorM5",
      status: 0,
      codigo: "TIEMPO_AGOTADO",
      origen: "incierto",
    });

    await vi.runAllTimersAsync();
    await resultado;

    expect(fetchSimulado).toHaveBeenCalledTimes(1);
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
        name: "ErrorM5",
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
      name: "ErrorM5",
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
      name: "ErrorM5",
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
      name: "ErrorM5",
      status: 0,
      codigo: "M5_NO_CONFIGURADO",
    });
    expect(fetchSimulado).not.toHaveBeenCalled();
  });
});

describe("listarOfertasAceptadasM5", () => {
  const oferta = {
    oferta_id: cuerpo.oferta_id,
    solicitud_id: cuerpo.solicitud_id,
    conductor_id: cuerpo.conductor_id,
    estado: "aceptada",
    creada_en: "2026-12-01T12:00:00Z",
    vence_en: "2026-12-01T12:00:30Z",
    respondida_en: "2026-12-01T12:00:05Z",
  };

  it("lista y deduplica las ofertas aceptadas del conductor", async () => {
    const fetchSimulado = simularRespuesta(200, [
      oferta,
      oferta,
      { ...oferta, oferta_id: uid(399), estado: "rechazada" },
      { ...oferta, oferta_id: uid(398), conductor_id: uid(99) },
    ]);

    const resultado = await listarOfertasAceptadasM5(
      oferta.conductor_id,
      opciones
    );

    const { url, init } = primeraLlamada(fetchSimulado);
    expect(url.pathname).toBe(
      `/api/v1/conductores/${oferta.conductor_id}/ofertas`
    );
    expect(url.searchParams.get("estado")).toBe("aceptada");
    expect(init.method).toBe("GET");
    expect(resultado).toEqual([
      {
        oferta_id: oferta.oferta_id,
        solicitud_id: oferta.solicitud_id,
        conductor_id: oferta.conductor_id,
        respondida_en: oferta.respondida_en,
      },
    ]);
  });

  it("rechaza una respuesta que no es un array", async () => {
    simularRespuesta(200, { ofertas: [oferta] });

    await expect(
      listarOfertasAceptadasM5(oferta.conductor_id, opciones)
    ).rejects.toMatchObject({
      status: 502,
      codigo: "RESPUESTA_INCONSISTENTE",
    });
  });
});

describe("consultarOfertaAceptadaM5", () => {
  const oferta = {
    oferta_id: cuerpo.oferta_id,
    solicitud_id: cuerpo.solicitud_id,
    conductor_id: cuerpo.conductor_id,
    estado: "aceptada",
    creada_en: "2026-12-01T12:00:00Z",
    vence_en: "2026-12-01T12:00:30Z",
  };

  const consultar = () =>
    consultarOfertaAceptadaM5(
      oferta.oferta_id,
      oferta.conductor_id,
      opciones
    );

  it("consulta las ofertas aceptadas mediante GET", async () => {
    const fetchSimulado = simularRespuesta(200, [oferta]);

    const resultado = await consultar();

    const { url, init } = primeraLlamada(fetchSimulado);

    expect(url.pathname).toBe(
      `/api/v1/conductores/${oferta.conductor_id}/ofertas`
    );
    expect(url.searchParams.get("estado")).toBe("aceptada");
    expect(init.method).toBe("GET");
    expect(init.cache).toBe("no-store");
    expect(init.body).toBeUndefined();

    expect(new Headers(init.headers).get("Authorization"))
      .toBe("Bearer token-m5");

    expect(resultado).toEqual({
      oferta_id: oferta.oferta_id,
      solicitud_id: oferta.solicitud_id,
      conductor_id: oferta.conductor_id,
      estado: "aceptada",
    });
  });

  it("normaliza los errores de conexión de la consulta", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("sin conexión")));

    await expect(consultar()).rejects.toMatchObject({
      status: 0, codigo: "ERROR_CONEXION", origen: "incierto",
    });
  });

  it("aplica el timeout también al leer el cuerpo de la consulta", async () => {
    vi.useFakeTimers();
    vi.stubGlobal("fetch", vi.fn(async (_url, { signal }: RequestInit) => ({
      ok: true,
      json: () => new Promise((_, reject) => {
        signal?.addEventListener("abort", () => reject(signal.reason), { once: true });
      }),
    })));

    const resultado = expect(consultar()).rejects.toMatchObject({
      status: 0, codigo: "TIEMPO_AGOTADO", origen: "incierto",
    });
    await vi.advanceTimersByTimeAsync(10_000);
    await resultado;
  });

  it("devuelve null si no hay ofertas", async () => {
    simularRespuesta(200, []);

    await expect(consultar()).resolves.toBeNull();
  });

  it("elige la oferta aceptada entre varias del arreglo", async () => {
    simularRespuesta(200, [
      { ...oferta, oferta_id: uid(342), estado: "rechazada" },
      oferta,
    ]);

    await expect(consultar()).resolves.toMatchObject({
      oferta_id: oferta.oferta_id,
      estado: "aceptada",
    });
  });

  it("usa M5_API_URL y agrega /api/v1 cuando la base no lo incluye", async () => {
    vi.stubEnv("M5_API_URL", "http://m5.env:9000");
    const fetchSimulado = simularRespuesta(200, [oferta]);

    await consultarOfertaAceptadaM5(oferta.oferta_id, oferta.conductor_id, {
      token: "token-m5",
    });

    expect(primeraLlamada(fetchSimulado).url.pathname).toBe(
      `/api/v1/conductores/${oferta.conductor_id}/ofertas`
    );
  });

  it("no duplica /api/v1 si M5_API_URL ya lo incluye", async () => {
    vi.stubEnv("M5_API_URL", "http://m5.env:9000/api/v1/");
    const fetchSimulado = simularRespuesta(200, [oferta]);

    await consultarOfertaAceptadaM5(oferta.oferta_id, oferta.conductor_id, {
      token: "token-m5",
    });

    expect(primeraLlamada(fetchSimulado).url.pathname).toBe(
      `/api/v1/conductores/${oferta.conductor_id}/ofertas`
    );
  });

  it.each([
    { oferta_id: uid(999) },
    { conductor_id: uid(999) },
    { estado: "pendiente" },
    { estado: "rechazada" },
    { estado: "cancelada" },
    { estado: "vencida" },
    { solicitud_id: "invalido" },
  ])("ignora ofertas que no coinciden: %j", async (cambios) => {
    simularRespuesta(200, [{ ...oferta, ...cambios }]);

    await expect(consultar()).resolves.toBeNull();
  });

  it("rechaza coincidencias múltiples", async () => {
    simularRespuesta(200, [oferta, oferta]);

    await expect(consultar()).rejects.toMatchObject({
      status: 409,
      codigo: "OFERTA_AMBIGUA",
    });
  });

  it("rechaza una respuesta que no es un array", async () => {
    simularRespuesta(200, { ofertas: [oferta] });

    await expect(consultar()).rejects.toMatchObject({
      status: 502,
      codigo: "RESPUESTA_INCONSISTENTE",
    });
  });

  it.each([401, 403, 404])(
    "propaga el error HTTP %i de M5",
    async (status) => {
      simularRespuesta(status, {
        title: "Error de consulta",
      });

      await expect(consultar()).rejects.toMatchObject({
        status,
        name: "ErrorM5",
      });
    }
  );

  it("no consulta M5 con un identificador inválido", async () => {
    const fetchSimulado = simularRespuesta(200, []);

    await expect(
      consultarOfertaAceptadaM5(
        "invalido",
        oferta.conductor_id,
        opciones
      )
    ).rejects.toMatchObject({
      status: 400,
      codigo: "ID_INVALIDO",
    });

    expect(fetchSimulado).not.toHaveBeenCalled();
  });
});