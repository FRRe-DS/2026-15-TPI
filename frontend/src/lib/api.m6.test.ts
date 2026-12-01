import { describe, it, expect, vi, afterEach } from "vitest";
import {
  ErrorM6,
  listarViajes,
  obtenerViaje,
  registrarLlegada,
  iniciarViaje,
  completarViaje,
  cancelarViaje,
} from "./api.m6";
import { uid } from "../mocks/ids.mock";

const API = "http://m6.test";
const TOKEN = "jwt-m1-driver-token";
const opciones = { token: TOKEN, apiUrl: API };
const tripId = uid(77);

function responder(
  status: number,
  cuerpo: unknown,
  headers: Record<string, string> = {}
) {
  const fetchSimulado = vi.fn().mockResolvedValue({
    ok: status >= 200 && status < 300,
    status,
    statusText: "Problem",
    headers: new Headers(headers),
    json: async () => cuerpo,
  });
  vi.stubGlobal("fetch", fetchSimulado);
  return fetchSimulado;
}

type FetchSimulado = ReturnType<typeof responder>;

function primeraLlamada(fetchSimulado: FetchSimulado) {
  const [url, init] = fetchSimulado.mock.calls[0] as [string, RequestInit];
  return { url: new URL(url), headers: new Headers(init.headers), init };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("lecturas de M6", () => {
  it("listarViajes hace GET /trips con el token explícito y devuelve el listado", async () => {
    const viajes = [{ id: tripId, state: "PENDING_ARRIVAL" }];
    const fetchSimulado = responder(200, viajes);

    const resultado = await listarViajes(opciones);

    const { url, headers } = primeraLlamada(fetchSimulado);
    expect(url.pathname).toBe("/trips");
    expect(headers.get("Authorization")).toBe(`Bearer ${TOKEN}`);
    expect(headers.get("Accept")).toBe("application/json");
    expect(resultado.datos).toEqual(viajes);
  });

  it("obtenerViaje hace GET /trips/{tripId} y expone el ETag de la respuesta", async () => {
    const viaje = { id: tripId, state: "DRIVER_ARRIVED" };
    const fetchSimulado = responder(200, viaje, { ETag: '"version-7"' });

    const resultado = await obtenerViaje(tripId, opciones);

    const { url, headers, init } = primeraLlamada(fetchSimulado);
    expect(url.pathname).toBe(`/trips/${tripId}`);
    expect(init.method).toBe("GET");
    expect(headers.get("Authorization")).toBe(`Bearer ${TOKEN}`);
    expect(resultado.datos).toEqual(viaje);
    expect(resultado.etag).toBe('"version-7"');
  });

  it("no envía If-Match en lecturas cuando no hay versión previa", async () => {
    const fetchSimulado = responder(200, []);

    await listarViajes(opciones);

    expect(primeraLlamada(fetchSimulado).headers.has("If-Match")).toBe(false);
  });
});

describe("acciones de M6", () => {
  it("registrarLlegada hace POST /arrived sin cuerpo con Idempotency-Key estable", async () => {
    const fetchSimulado = responder(200, { id: tripId, state: "DRIVER_ARRIVED" });

    await registrarLlegada(tripId, opciones);
    await registrarLlegada(tripId, opciones);

    expect(fetchSimulado).toHaveBeenCalledTimes(2);
    const primera = primeraLlamada(fetchSimulado);
    const segundaLlamada = fetchSimulado.mock.calls[1] as [string, RequestInit];
    const segunda = new Headers(segundaLlamada[1].headers);
    expect(primera.url.pathname).toBe(`/trips/${tripId}/arrived`);
    expect(primera.init.method).toBe("POST");
    expect(primera.init.body).toBeUndefined();
    expect(primera.headers.get("Idempotency-Key")).toBe(`m6:${tripId}:arrived`);
    expect(segunda.get("Idempotency-Key")).toBe(primera.headers.get("Idempotency-Key"));
  });

  it("iniciarViaje envía {verificationToken} y una clave de idempotencia distinta por acción", async () => {
    const fetchSimulado = responder(200, { id: tripId, state: "IN_PROGRESS" });

    await iniciarViaje(tripId, { verificationToken: "qr-token" }, opciones);

    const { url, headers, init } = primeraLlamada(fetchSimulado);
    expect(url.pathname).toBe(`/trips/${tripId}/start`);
    expect(init.method).toBe("POST");
    expect(headers.get("Content-Type")).toBe("application/json");
    expect(JSON.parse(init.body as string)).toEqual({ verificationToken: "qr-token" });
    expect(headers.get("Idempotency-Key")).toBe(`m6:${tripId}:start`);
  });

  it("completarViaje envía {distanceKm} y devuelve el ETag de la confirmación", async () => {
    const fetchSimulado = responder(200, { id: tripId, state: "COMPLETED" }, {
      ETag: '"version-8"',
    });

    const resultado = await completarViaje(tripId, { distanceKm: 12.5 }, opciones);

    const { url, headers, init } = primeraLlamada(fetchSimulado);
    expect(url.pathname).toBe(`/trips/${tripId}/complete`);
    expect(JSON.parse(init.body as string)).toEqual({ distanceKm: 12.5 });
    expect(headers.get("Idempotency-Key")).toBe(`m6:${tripId}:complete`);
    expect(resultado.etag).toBe('"version-8"');
  });

  it("cancelarViaje envía {reason} con su propia clave de idempotencia", async () => {
    const fetchSimulado = responder(200, { id: tripId, state: "CANCELLED" });

    await cancelarViaje(tripId, { reason: "DRIVER_NO_SHOW" }, opciones);

    const { url, headers, init } = primeraLlamada(fetchSimulado);
    expect(url.pathname).toBe(`/trips/${tripId}/cancel`);
    expect(JSON.parse(init.body as string)).toEqual({ reason: "DRIVER_NO_SHOW" });
    expect(headers.get("Idempotency-Key")).toBe(`m6:${tripId}:cancel`);
  });

  it("envía If-Match con la versión recibida cuando la acción la requiere", async () => {
    const fetchSimulado = responder(200, { id: tripId, state: "IN_PROGRESS" });

    await iniciarViaje(
      tripId,
      { verificationToken: "qr-token" },
      { ...opciones, ifMatch: '"version-7"' }
    );

    expect(primeraLlamada(fetchSimulado).headers.get("If-Match")).toBe('"version-7"');
  });

  it("respeta una Idempotency-Key explícita para reintentos coordinados", async () => {
    const fetchSimulado = responder(200, { id: tripId, state: "DRIVER_ARRIVED" });

    await registrarLlegada(tripId, {
      ...opciones,
      idempotencyKey: "reintento-llegada-77",
    });

    expect(primeraLlamada(fetchSimulado).headers.get("Idempotency-Key")).toBe(
      "reintento-llegada-77"
    );
  });
});

describe("errores application/problem+json de M6", () => {
  const problema = (status: number, codigo: string) => ({
    type: "https://m6.test/problems/conflict",
    title: "Conflicto de estado",
    status,
    detail: "El viaje ya avanzó de estado.",
    code: codigo,
  });

  it.each([401, 403, 404, 409, 412, 503])(
    "conserva status y código del problema %i",
    async (status) => {
      const codigo = `M6_ERROR_${status}`;
      responder(status, problema(status, codigo));

      await expect(registrarLlegada(tripId, opciones)).rejects.toMatchObject({
        name: "ErrorM6",
        status,
        codigo,
      });
    }
  );

  it("usa detail como mensaje y type como tipo del problema", async () => {
    responder(409, problema(409, "TRIP_STATE_CONFLICT"));

    await expect(registrarLlegada(tripId, opciones)).rejects.toMatchObject({
      message: "El viaje ya avanzó de estado.",
      tipo: "https://m6.test/problems/conflict",
    });
  });

  it("cae a title si el problema no trae detail", async () => {
    responder(412, { title: "Precondition Failed", status: 412, code: "ETAG_MISMATCH" });

    await expect(cancelarViaje(tripId, { reason: "OTRO" }, opciones)).rejects.toMatchObject({
      status: 412,
      codigo: "ETAG_MISMATCH",
      message: "Precondition Failed",
    });
  });

  it("lanza ErrorM6 con status 0 si falla la conexión", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("sin red")));

    await expect(listarViajes(opciones)).rejects.toMatchObject({
      name: "ErrorM6",
      status: 0,
    });
  });

  it("no llama a M6 si el tripId no es un UUID", async () => {
    const fetchSimulado = responder(200, {});

    await expect(obtenerViaje("../trips/otro", opciones)).rejects.toMatchObject({
      name: "ErrorM6",
      status: 400,
      codigo: "ID_INVALIDO",
    });
    expect(fetchSimulado).not.toHaveBeenCalled();
  });
});
