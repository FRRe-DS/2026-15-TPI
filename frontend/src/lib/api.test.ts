import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { listarConductores, obtenerEstado, ErrorApi } from "./api";
import * as tokenModule from "./token";
import type { ConductorConUbicacion } from "./tipos";
import { uid } from "../mocks/ids.mock";

describe("listarConductores", () => {
  const originalEnv = process.env;

  beforeEach(() => {
    vi.restoreAllMocks();
    process.env = {
      ...originalEnv,
      API_URL: "http://api.test:8080/api/v1",
    };
    // Mock default token resolution
    vi.spyOn(tokenModule, "obtenerToken").mockResolvedValue("test-bearer-token");
  });

  afterEach(() => {
    process.env = originalEnv;
  });

  it("envía Authorization: Bearer, llama a GET {API_URL}/conductores y devuelve el listado", async () => {
    const mockConductores: ConductorConUbicacion[] = [
      {
        id: uid(1),
        dni: "12345678",
        nombre: "Juan",
        apellido: "Pérez",
        telefono: "1122334455",
        email: "juan.perez@example.com",
        habilitacion: "APROBADA",
        estado: "DISPONIBLE",
        documentos: [],
        vehiculos: [
          {
            id: uid(10),
            tipo: "AUTO",
            patente: "AB123CD",
            marca: "Toyota",
            modelo: "Corolla",
            anio: 2022,
            habilitacion: "APROBADA",
          },
        ],
        latitud: -27.451,
        longitud: -58.986,
        fecha_act_ubic: "2026-10-22T12:00:00Z",
      },
    ];

    const mockFetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => mockConductores,
    });
    vi.stubGlobal("fetch", mockFetch);

    const resultado = await listarConductores();

    expect(resultado).toEqual(mockConductores);
    expect(mockFetch).toHaveBeenCalledTimes(1);

    const [url, options] = mockFetch.mock.calls[0];
    expect(url).toBe("http://api.test:8080/api/v1/conductores");
    expect(options.method).toBe("GET");
    expect(options.headers.Authorization).toBe("Bearer test-bearer-token");
  });

  it("lanza ErrorApi ante error 401", async () => {
    const mockFetch = vi.fn().mockResolvedValue({
      ok: false,
      status: 401,
      statusText: "Unauthorized",
      json: async () => ({
        codigo: "TOKEN_INVALIDO",
        mensaje: "Token expirado o no válido",
      }),
    });
    vi.stubGlobal("fetch", mockFetch);

    await expect(listarConductores()).rejects.toThrow(ErrorApi);

    try {
      await listarConductores();
    } catch (err: unknown) {
      expect(err).toBeInstanceOf(ErrorApi);
      const apiErr = err as ErrorApi;
      expect(apiErr.status).toBe(401);
      expect(apiErr.message).toMatch(/Token expirado o no válido|401/);
    }
  });

  it("lanza ErrorApi ante error 500", async () => {
    const mockFetch = vi.fn().mockResolvedValue({
      ok: false,
      status: 500,
      statusText: "Internal Server Error",
      json: async () => ({
        codigo: "ERROR_INTERNO",
        mensaje: "Error inesperado en el servidor",
      }),
    });
    vi.stubGlobal("fetch", mockFetch);

    await expect(listarConductores()).rejects.toThrow(ErrorApi);

    try {
      await listarConductores();
    } catch (err: unknown) {
      expect(err).toBeInstanceOf(ErrorApi);
      const apiErr = err as ErrorApi;
      expect(apiErr.status).toBe(500);
      expect(apiErr.message).toMatch(/Error inesperado en el servidor|500/);
    }
  });

  it("propaga Retry-After de un 429 como reintentarDesde", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({
      ok: false,
      status: 429,
      statusText: "Too Many Requests",
      headers: new Headers({ "Retry-After": "30" }),
      json: async () => ({
        codigo: "DEMASIADAS_SOLICITUDES",
        mensaje: "Esperá antes de reintentar",
      }),
    }));
    const antes = Date.now();

    const error = await listarConductores().catch((e: unknown) => e);

    expect(error).toBeInstanceOf(ErrorApi);
    const apiErr = error as ErrorApi;
    expect(apiErr.status).toBe(429);
    expect(apiErr.codigo).toBe("DEMASIADAS_SOLICITUDES");
    expect(apiErr.reintentarDesde).toBeGreaterThanOrEqual(antes + 30_000);
    expect(apiErr.reintentarDesde).toBeLessThanOrEqual(Date.now() + 30_000);
  });
});

describe("pedir (cliente M3)", () => {
  const opciones = {
    token: "token-de-prueba",
    apiUrl: "http://api.test:8080/api/v1",
  };

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("traduce el timeout de la petición a TIEMPO_AGOTADO", async () => {
    vi.useFakeTimers();
    const controlador = new AbortController();
    vi.spyOn(AbortSignal, "timeout").mockImplementation((ms) => {
      setTimeout(() => controlador.abort(new DOMException("Aborted", "AbortError")), ms);
      return controlador.signal;
    });
    const fetchSimulado = vi.fn((_url: string, init?: RequestInit) =>
      new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => {
          reject(new DOMException("Aborted", "AbortError"));
        });
      }),
    );
    vi.stubGlobal("fetch", fetchSimulado);

    const solicitud = obtenerEstado(uid(1), opciones);
    const resultado = expect(solicitud).rejects.toMatchObject({
      name: "ErrorApi",
      status: 0,
      codigo: "TIEMPO_AGOTADO",
    });

    vi.advanceTimersByTime(10_000);

    await resultado;
    expect(fetchSimulado).toHaveBeenCalledTimes(1);
  });

  it("traduce un 200 que no es JSON a RESPUESTA_INCONSISTENTE", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      statusText: "",
      json: async () => {
        throw new SyntaxError("Unexpected end of JSON input");
      },
    }));

    await expect(obtenerEstado(uid(1), opciones)).rejects.toMatchObject({
      name: "ErrorApi",
      status: 502,
      codigo: "RESPUESTA_INCONSISTENTE",
    });
  });

  it("propaga Retry-After de un 429 como reintentarDesde", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({
      ok: false,
      status: 429,
      statusText: "Too Many Requests",
      headers: new Headers({ "Retry-After": "30" }),
      json: async () => ({
        codigo: "DEMASIADAS_SOLICITUDES",
        mensaje: "Esperá antes de reintentar",
      }),
    }));
    const antes = Date.now();

    const error = await obtenerEstado(uid(1), opciones).catch((e: unknown) => e);

    expect(error).toBeInstanceOf(ErrorApi);
    const apiErr = error as ErrorApi;
    expect(apiErr.status).toBe(429);
    expect(apiErr.codigo).toBe("DEMASIADAS_SOLICITUDES");
    expect(apiErr.reintentarDesde).toBeGreaterThanOrEqual(antes + 30_000);
    expect(apiErr.reintentarDesde).toBeLessThanOrEqual(Date.now() + 30_000);
  });
});
