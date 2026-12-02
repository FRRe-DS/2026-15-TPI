import { describe, it, expect, vi, afterEach } from "vitest";

vi.mock("next/dist/compiled/server-only", () => ({}));

import {
  ErrorM6,
  buscarViajePorSolicitud,
  listarViajes,
  obtenerViaje,
  registrarLlegada,
  iniciarViaje,
  completarViaje,
  cancelarViaje,
  type DatosFinalizacionM6,
  type EstadoViajeM6,
} from "./api.m6";
import { uid } from "../mocks/ids.mock";

const API = "http://m6.test";
const TOKEN = "jwt-m1-driver-token";
const opciones = { token: TOKEN, apiUrl: API };
const tripId = uid(77);
const solicitudId = uid(900);
const driverId = uid(902);

function respuestaHttp(
  status: number,
  cuerpo: unknown,
  headers: Record<string, string> = {}
) {
  return {
    ok: status >= 200 && status < 300,
    status,
    statusText: "Problem",
    headers: new Headers(headers),
    json: async () => cuerpo,
  };
}

function responder(
  status: number,
  cuerpo: unknown,
  headers: Record<string, string> = {}
) {
  const fetchSimulado = vi.fn().mockResolvedValue(
    respuestaHttp(status, cuerpo, headers)
  );
  vi.stubGlobal("fetch", fetchSimulado);
  return fetchSimulado;
}

interface RespuestaSimulada {
  status: number;
  cuerpo: unknown;
  headers?: Record<string, string>;
}

function responderSecuencia(respuestas: RespuestaSimulada[]) {
  const fetchSimulado = vi.fn().mockImplementation(async () => {
    const indice = fetchSimulado.mock.calls.length - 1;
    const respuesta = respuestas[indice];
    if (!respuesta) {
      throw new Error(`Llamada inesperada a fetch #${indice + 1}`);
    }
    return respuestaHttp(respuesta.status, respuesta.cuerpo, respuesta.headers);
  });
  vi.stubGlobal("fetch", fetchSimulado);
  return fetchSimulado;
}

type FetchSimulado = ReturnType<typeof responder>;

function llamada(fetchSimulado: FetchSimulado, indice: number) {
  const [url, init] = fetchSimulado.mock.calls[indice] as [string, RequestInit];
  return { url: new URL(url), headers: new Headers(init.headers), init };
}

function primeraLlamada(fetchSimulado: FetchSimulado) {
  return llamada(fetchSimulado, 0);
}

function resumenViaje(
  id: string,
  state: EstadoViajeM6 = "PENDING_ARRIVAL"
) {
  return { id, state };
}

function paginaViajes(
  items: unknown[],
  page = 1,
  pageSize = 100,
  total = items.length
) {
  return { items, page, pageSize, total };
}

function detalleViaje(
  id: string,
  requestId: string,
  state: EstadoViajeM6 = "PENDING_ARRIVAL"
) {
  return {
    id,
    requestId,
    state,
    clientId: uid(901),
    driverId: uid(902),
    originAddress: "Origen",
    destinationAddress: "Destino",
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("lecturas de M6", () => {
  it("listarViajes hace GET /trips con filtros, paginación y token explícito", async () => {
    const pagina = paginaViajes([resumenViaje(tripId)], 1, 100, 1);
    const fetchSimulado = responder(200, pagina);

    const resultado = await listarViajes({
      ...opciones,
      estados: ["PENDING_ARRIVAL", "DRIVER_ARRIVED", "IN_PROGRESS"],
      page: 1,
      pageSize: 100,
    });

    const { url, headers } = primeraLlamada(fetchSimulado);
    expect(url.pathname).toBe("/trips");
    expect(url.searchParams.get("state")).toBe(
      "PENDING_ARRIVAL,DRIVER_ARRIVED,IN_PROGRESS"
    );
    expect(url.searchParams.get("page")).toBe("1");
    expect(url.searchParams.get("pageSize")).toBe("100");
    expect(headers.get("Authorization")).toBe(`Bearer ${TOKEN}`);
    expect(headers.get("Accept")).toBe("application/json");
    expect(primeraLlamada(fetchSimulado).init.cache).toBe("no-store");
    expect(resultado.datos).toEqual(pagina);
  });

  it("no llama a M6 si falta el token DRIVER", async () => {
    const fetchSimulado = responder(200, paginaViajes([]));

    await expect(
      listarViajes({ token: "   ", apiUrl: API })
    ).rejects.toMatchObject({
      name: "ErrorM6",
      status: 401,
      codigo: "TOKEN_REQUERIDO",
    });
    expect(fetchSimulado).not.toHaveBeenCalled();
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
    const fetchSimulado = responder(200, paginaViajes([]));

    await listarViajes(opciones);

    expect(primeraLlamada(fetchSimulado).headers.has("If-Match")).toBe(false);
  });
});

describe("correlación oferta→viaje (T018-A)", () => {
  it("usa solo la coincidencia exacta entre requestId y solicitud_id", async () => {
    const otroId = uid(78);
    const fetchSimulado = responderSecuencia([
      {
        status: 200,
        cuerpo: paginaViajes(
          [resumenViaje(otroId), resumenViaje(tripId, "DRIVER_ARRIVED")],
          1,
          100,
          2
        ),
      },
      {
        status: 200,
        cuerpo: detalleViaje(otroId, uid(901)),
      },
      {
        status: 200,
        cuerpo: detalleViaje(tripId, solicitudId, "DRIVER_ARRIVED"),
        headers: { ETag: '"version-7"' },
      },
    ]);

    const resultado = await buscarViajePorSolicitud(solicitudId, driverId, opciones);

    expect(resultado?.datos.id).toBe(tripId);
    expect(resultado?.datos.requestId).toBe(solicitudId);
    expect(resultado?.etag).toBe('"version-7"');

    const listado = llamada(fetchSimulado, 0).url;
    expect(listado.pathname).toBe("/trips");
    expect(listado.searchParams.get("state")).toBe(
      "PENDING_ARRIVAL,DRIVER_ARRIVED,IN_PROGRESS"
    );
    expect(listado.searchParams.get("page")).toBe("1");
    expect(listado.searchParams.get("pageSize")).toBe("100");
    expect(llamada(fetchSimulado, 1).url.pathname).toBe(`/trips/${otroId}`);
    expect(llamada(fetchSimulado, 2).url.pathname).toBe(`/trips/${tripId}`);
  });

  it("recorre las páginas siguientes hasta encontrar la coincidencia", async () => {
    const otroId = uid(78);
    const fetchSimulado = responderSecuencia([
      {
        status: 200,
        cuerpo: paginaViajes([resumenViaje(otroId)], 1, 100, 2),
      },
      {
        status: 200,
        cuerpo: detalleViaje(otroId, uid(901)),
      },
      {
        status: 200,
        cuerpo: paginaViajes([resumenViaje(tripId)], 2, 100, 2),
      },
      {
        status: 200,
        cuerpo: detalleViaje(tripId, solicitudId),
      },
    ]);

    const resultado = await buscarViajePorSolicitud(solicitudId, driverId, opciones);

    expect(resultado?.datos.id).toBe(tripId);
    expect(llamada(fetchSimulado, 2).url.searchParams.get("page")).toBe("2");
    expect(llamada(fetchSimulado, 2).url.searchParams.get("pageSize")).toBe(
      "100"
    );
  });

  it("devuelve null cuando no hay viajes activos", async () => {
    const fetchSimulado = responderSecuencia([
      {
        status: 200,
        cuerpo: paginaViajes([], 1, 100, 0),
      },
    ]);

    const resultado = await buscarViajePorSolicitud(solicitudId, driverId, opciones);

    expect(resultado).toBeNull();
    expect(fetchSimulado).toHaveBeenCalledTimes(1);
  });

  it("devuelve null cuando M5 todavía no creó el viaje", async () => {
    const otroId = uid(78);
    const fetchSimulado = responderSecuencia([
      {
        status: 200,
        cuerpo: paginaViajes([resumenViaje(otroId)], 1, 100, 1),
      },
      {
        status: 200,
        cuerpo: detalleViaje(otroId, uid(901)),
      },
    ]);

    const resultado = await buscarViajePorSolicitud(solicitudId, driverId, opciones);

    expect(resultado).toBeNull();
    expect(fetchSimulado).toHaveBeenCalledTimes(2);
  });

  it("ignora una coincidencia cuyo detalle ya no está activo", async () => {
    const fetchSimulado = responderSecuencia([
      {
        status: 200,
        cuerpo: paginaViajes([resumenViaje(tripId)], 1, 100, 1),
      },
      {
        status: 200,
        cuerpo: detalleViaje(tripId, solicitudId, "COMPLETED"),
      },
    ]);

    const resultado = await buscarViajePorSolicitud(solicitudId, driverId, opciones);

    expect(resultado).toBeNull();
    expect(fetchSimulado).toHaveBeenCalledTimes(2);
  });

  it("prefiere la coincidencia activa si otra ya terminó", async () => {
    const inactivoId = uid(78);
    const activoId = uid(79);
    const fetchSimulado = responderSecuencia([
      {
        status: 200,
        cuerpo: paginaViajes(
          [resumenViaje(inactivoId), resumenViaje(activoId)],
          1,
          100,
          2
        ),
      },
      {
        status: 200,
        cuerpo: detalleViaje(inactivoId, solicitudId, "COMPLETED"),
      },
      {
        status: 200,
        cuerpo: detalleViaje(activoId, solicitudId, "IN_PROGRESS"),
      },
    ]);

    const resultado = await buscarViajePorSolicitud(solicitudId, driverId, opciones);

    expect(resultado?.datos.id).toBe(activoId);
    expect(resultado?.datos.state).toBe("IN_PROGRESS");
    expect(fetchSimulado).toHaveBeenCalledTimes(3);
  });

  it("falla cerrado si más de un viaje activo coincide con la misma solicitud", async () => {
    const primerId = uid(78);
    const segundoId = uid(79);
    const fetchSimulado = responderSecuencia([
      {
        status: 200,
        cuerpo: paginaViajes(
          [resumenViaje(primerId), resumenViaje(segundoId)],
          1,
          100,
          2
        ),
      },
      {
        status: 200,
        cuerpo: detalleViaje(primerId, solicitudId),
      },
      {
        status: 200,
        cuerpo: detalleViaje(segundoId, solicitudId),
      },
    ]);

    await expect(
      buscarViajePorSolicitud(solicitudId, driverId, opciones)
    ).rejects.toMatchObject({
      name: "ErrorM6",
      status: 409,
      codigo: "CORRELACION_AMBIGUA",
    });
    expect(fetchSimulado).toHaveBeenCalledTimes(3);
  });

  it("no devuelve el viaje si el driverId no es el conductor esperado (#163.3)", async () => {
    const fetchSimulado = responderSecuencia([
      {
        status: 200,
        cuerpo: paginaViajes([resumenViaje(tripId)], 1, 100, 1),
      },
      {
        status: 200,
        cuerpo: detalleViaje(tripId, solicitudId),
      },
    ]);

    await expect(
      buscarViajePorSolicitud(solicitudId, uid(999), opciones)
    ).rejects.toMatchObject({
      name: "ErrorM6",
      status: 403,
      codigo: "VIAJE_DE_OTRO_CONDUCTOR",
    });
    expect(fetchSimulado).toHaveBeenCalledTimes(2);
  });

  it("no llama a M6 si el driverId no es un UUID", async () => {
    const fetchSimulado = responder(200, {});

    await expect(
      buscarViajePorSolicitud(solicitudId, "no-uuid", opciones)
    ).rejects.toMatchObject({
      name: "ErrorM6",
      status: 400,
      codigo: "ID_INVALIDO",
    });
    expect(fetchSimulado).not.toHaveBeenCalled();
  });

  it("falla cerrado si una página repite un viaje ya revisado", async () => {
    const otroId = uid(78);
    const fetchSimulado = responderSecuencia([
      {
        status: 200,
        cuerpo: paginaViajes([resumenViaje(otroId)], 1, 100, 2),
      },
      {
        status: 200,
        cuerpo: detalleViaje(otroId, uid(901)),
      },
      {
        status: 200,
        cuerpo: paginaViajes([resumenViaje(otroId)], 2, 100, 2),
      },
    ]);

    await expect(
      buscarViajePorSolicitud(solicitudId, driverId, opciones)
    ).rejects.toMatchObject({
      name: "ErrorM6",
      status: 502,
      codigo: "PAGINACION_INCONSISTENTE",
    });
    expect(fetchSimulado).toHaveBeenCalledTimes(3);
  });

  it("falla cerrado si el total es menor que los viajes de la página", async () => {
    const fetchSimulado = responderSecuencia([
      {
        status: 200,
        cuerpo: paginaViajes(
          [resumenViaje(tripId), resumenViaje(uid(78))],
          1,
          100,
          1
        ),
      },
    ]);

    await expect(
      buscarViajePorSolicitud(solicitudId, driverId, opciones)
    ).rejects.toMatchObject({
      name: "ErrorM6",
      status: 502,
      codigo: "PAGINACION_INCONSISTENTE",
    });
    expect(fetchSimulado).toHaveBeenCalledTimes(1);
  });

  it("falla cerrado si el detalle no corresponde al viaje listado", async () => {
    const otroId = uid(78);
    const fetchSimulado = responderSecuencia([
      {
        status: 200,
        cuerpo: paginaViajes([resumenViaje(tripId)], 1, 100, 1),
      },
      {
        status: 200,
        cuerpo: detalleViaje(otroId, solicitudId, "IN_PROGRESS"),
      },
    ]);

    await expect(
      buscarViajePorSolicitud(solicitudId, driverId, opciones)
    ).rejects.toMatchObject({
      name: "ErrorM6",
      status: 502,
      codigo: "RESPUESTA_INCONSISTENTE",
    });
    expect(fetchSimulado).toHaveBeenCalledTimes(2);
  });

  it("no llama a M6 si el solicitud_id no es un UUID", async () => {
    const fetchSimulado = responder(200, {});

    await expect(
      buscarViajePorSolicitud("../solicitudes/otra", driverId, opciones)
    ).rejects.toMatchObject({
      name: "ErrorM6",
      status: 400,
      codigo: "ID_INVALIDO",
    });
    expect(fetchSimulado).not.toHaveBeenCalled();
  });

  it("propaga los errores de M6 al consultar candidatos", async () => {
    const fetchSimulado = responderSecuencia([
      {
        status: 200,
        cuerpo: paginaViajes([resumenViaje(tripId)], 1, 100, 1),
      },
      {
        status: 503,
        cuerpo: { detail: "M6 no disponible", code: "M6_UNAVAILABLE" },
      },
    ]);

    await expect(
      buscarViajePorSolicitud(solicitudId, driverId, opciones)
    ).rejects.toMatchObject({
      name: "ErrorM6",
      status: 503,
      codigo: "M6_UNAVAILABLE",
    });
    expect(fetchSimulado).toHaveBeenCalledTimes(2);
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

  it("iniciarViaje no deriva la Idempotency-Key del verificationToken", async () => {
    const fetchSimulado = responder(200, { id: tripId, state: "IN_PROGRESS" });

    await iniciarViaje(tripId, { verificationToken: "qr-token" }, opciones);

    const { url, headers, init } = primeraLlamada(fetchSimulado);
    expect(url.pathname).toBe(`/trips/${tripId}/start`);
    expect(init.method).toBe("POST");
    expect(headers.get("Content-Type")).toBe("application/json");
    expect(JSON.parse(init.body as string)).toEqual({ verificationToken: "qr-token" });
    // #163.6: el header no contiene ni el token ni una huella derivada del cuerpo.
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

  it("completarViaje admite la forma 4.1.0 con coordenadas finales", async () => {
    const fetchSimulado = responder(200, { id: tripId, state: "COMPLETED" });

    await completarViaje(
      tripId,
      { finalLatitude: -27.4511, finalLongitude: -58.9867 },
      opciones
    );

    const { init } = primeraLlamada(fetchSimulado);
    expect(JSON.parse(init.body as string)).toEqual({
      finalLatitude: -27.4511,
      finalLongitude: -58.9867,
    });
  });

  it("rechaza coordenadas finales inválidas antes de llamar a M6", async () => {
    const fetchSimulado = responder(200, { id: tripId, state: "COMPLETED" });

    await expect(
      completarViaje(
        tripId,
        { finalLatitude: 120, finalLongitude: -58.9867 },
        opciones
      )
    ).rejects.toMatchObject({
      status: 400,
      codigo: "DATOS_FINALIZACION_INVALIDOS",
    });
    expect(fetchSimulado).not.toHaveBeenCalled();
  });

  it("cancelarViaje envía {reason} con su propia clave de idempotencia", async () => {
    const fetchSimulado = responder(200, { id: tripId, state: "CANCELLED" });

    await cancelarViaje(tripId, { reason: "DRIVER_NO_SHOW" }, opciones);

    const { url, headers, init } = primeraLlamada(fetchSimulado);
    expect(url.pathname).toBe(`/trips/${tripId}/cancel`);
    expect(JSON.parse(init.body as string)).toEqual({ reason: "DRIVER_NO_SHOW" });
    expect(headers.get("Idempotency-Key")).toBe(`m6:${tripId}:cancel`);
  });

  it("la clave por defecto no cambia con el cuerpo: el cliente coordina el intento lógico", async () => {
    const fetchSimulado = responder(200, { id: tripId, state: "CANCELLED" });
    await cancelarViaje(tripId, { reason: "VEHICLE_PROBLEM" }, opciones);
    await cancelarViaje(tripId, { reason: "OTHER" }, opciones);
    const claves = fetchSimulado.mock.calls.map(([, init]) =>
      new Headers(init.headers).get("Idempotency-Key"),
    );
    // Estable por viaje + acción, nunca derivada del cuerpo (#163.6).
    expect(claves).toEqual([
      `m6:${tripId}:cancel`,
      `m6:${tripId}:cancel`,
    ]);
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

  it("ignora una Idempotency-Key vacía y no envía If-Match vacío", async () => {
    const fetchSimulado = responder(200, { id: tripId, state: "DRIVER_ARRIVED" });

    await registrarLlegada(tripId, {
      ...opciones,
      idempotencyKey: "   ",
      ifMatch: " ",
    });

    const { headers } = primeraLlamada(fetchSimulado);
    expect(headers.get("Idempotency-Key")).toBe(`m6:${tripId}:arrived`);
    expect(headers.has("If-Match")).toBe(false);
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

  it("propaga Retry-After de un 429 como reintentarDesde", async () => {
    responder(
      429,
      { detail: "Demasiadas solicitudes", code: "DEMASIADAS_SOLICITUDES" },
      { "Retry-After": "30" }
    );
    const antes = Date.now();

    const error = await registrarLlegada(tripId, opciones).catch((e: unknown) => e);

    expect(error).toBeInstanceOf(ErrorM6);
    const errorM6 = error as ErrorM6;
    expect(errorM6.status).toBe(429);
    expect(errorM6.codigo).toBe("DEMASIADAS_SOLICITUDES");
    expect(errorM6.reintentarDesde).toBeGreaterThanOrEqual(antes + 30_000);
    expect(errorM6.reintentarDesde).toBeLessThanOrEqual(Date.now() + 30_000);
  });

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

const SOLICITUD_HEX = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee";

describe("robustez ante respuestas malformadas de M6", () => {
  it("falla cerrado con ErrorM6 si un ítem de la página es null", async () => {
    responderSecuencia([
      { status: 200, cuerpo: paginaViajes([null], 1, 100, 1) },
    ]);

    await expect(
      buscarViajePorSolicitud(solicitudId, driverId, opciones)
    ).rejects.toMatchObject({
      name: "ErrorM6",
      status: 502,
      codigo: "PAGINACION_INCONSISTENTE",
    });
  });

  it("falla cerrado con 502 (no con un 400 propio) si un ítem trae un id que no es UUID", async () => {
    const fetchSimulado = responderSecuencia([
      { status: 200, cuerpo: paginaViajes([{ id: "no-uuid", state: "PENDING_ARRIVAL" }], 1, 100, 1) },
    ]);

    await expect(
      buscarViajePorSolicitud(solicitudId, driverId, opciones)
    ).rejects.toMatchObject({ status: 502, codigo: "PAGINACION_INCONSISTENTE" });
    expect(fetchSimulado).toHaveBeenCalledTimes(1);
  });

  it("falla cerrado con ErrorM6 si el detalle de un viaje llega como null", async () => {
    responderSecuencia([
      { status: 200, cuerpo: paginaViajes([resumenViaje(tripId)], 1, 100, 1) },
      { status: 200, cuerpo: null },
    ]);

    await expect(
      buscarViajePorSolicitud(solicitudId, driverId, opciones)
    ).rejects.toMatchObject({
      name: "ErrorM6",
      status: 502,
      codigo: "RESPUESTA_INCONSISTENTE",
    });
  });

  it("encuentra el viaje aunque el solicitud_id llegue en mayúsculas", async () => {
    responderSecuencia([
      { status: 200, cuerpo: paginaViajes([resumenViaje(tripId)], 1, 100, 1) },
      { status: 200, cuerpo: detalleViaje(tripId, SOLICITUD_HEX, "DRIVER_ARRIVED") },
    ]);

    const resultado = await buscarViajePorSolicitud(SOLICITUD_HEX.toUpperCase(), driverId, opciones);

    expect(resultado?.datos.id).toBe(tripId);
  });

  it("encuentra el viaje aunque M6 devuelva el requestId en mayúsculas", async () => {
    responderSecuencia([
      { status: 200, cuerpo: paginaViajes([resumenViaje(tripId)], 1, 100, 1) },
      { status: 200, cuerpo: detalleViaje(tripId, SOLICITUD_HEX.toUpperCase(), "DRIVER_ARRIVED") },
    ]);

    const resultado = await buscarViajePorSolicitud(SOLICITUD_HEX, driverId, opciones);

    expect(resultado?.datos.id).toBe(tripId);
  });
});

describe("cuerpos ambiguos y claves explícitas en las acciones de M6", () => {
  it("completarViaje rechaza un cuerpo con la distancia y las coordenadas a la vez", async () => {
    const fetchSimulado = responder(200, { id: tripId, state: "COMPLETED" });
    const ambiguo = {
      distanceKm: 5,
      finalLatitude: -27.45,
      finalLongitude: -58.98,
    } as unknown as DatosFinalizacionM6;

    await expect(completarViaje(tripId, ambiguo, opciones)).rejects.toMatchObject({
      status: 400,
      codigo: "DATOS_FINALIZACION_INVALIDOS",
    });
    expect(fetchSimulado).not.toHaveBeenCalled();
  });

  it("usa tal cual la Idempotency-Key explícita aunque la acción lleve cuerpo", async () => {
    const fetchSimulado = responder(200, { id: tripId, state: "COMPLETED" });

    await completarViaje(
      tripId,
      { finalLatitude: -27.4511, finalLongitude: -58.9867 },
      { ...opciones, idempotencyKey: "intento-logico-1" }
    );
    await completarViaje(
      tripId,
      { finalLatitude: -27.4512, finalLongitude: -58.9868 },
      { ...opciones, idempotencyKey: "intento-logico-1" }
    );

    const claves = fetchSimulado.mock.calls.map(([, init]) =>
      new Headers(init.headers).get("Idempotency-Key")
    );
    expect(claves).toEqual(["intento-logico-1", "intento-logico-1"]);
  });
});
