import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  enviarUbicacionM3,
  generarRecorrido,
  iniciarSimuladorUbicacion,
  iniciarSimuladorUbicacionActiva,
  type PuntoUbicacion,
} from "./simuladorUbicacion";

const ORIGEN: PuntoUbicacion = { latitud: -34.6037, longitud: -58.3816 };
const DESTINO: PuntoUbicacion = { latitud: -34.5937, longitud: -58.3716 };

function crearSimulador(opciones: Partial<Parameters<typeof iniciarSimuladorUbicacion>[0]> = {}) {
  const enviar = vi.fn(async (_punto: PuntoUbicacion) => {});
  const estaOcupado = vi.fn(() => true);
  const recorrido = opciones.recorrido ?? generarRecorrido(ORIGEN, DESTINO, 3);
  const simulador = iniciarSimuladorUbicacion({
    recorrido,
    enviar,
    estaOcupado,
    intervaloMs: 5000,
    ...opciones,
  });
  return { enviar, estaOcupado, recorrido, simulador };
}

describe("generarRecorrido", () => {
  it("genera puntos equiespaciados entre el origen y el destino, con ambos extremos", () => {
    const puntos = generarRecorrido(ORIGEN, DESTINO, 5);

    expect(puntos).toHaveLength(5);
    expect(puntos[0]).toEqual(ORIGEN);
    expect(puntos[1]).toEqual({ latitud: -34.6012, longitud: -58.3791 });
    expect(puntos[2]).toEqual({ latitud: -34.5987, longitud: -58.3766 });
    expect(puntos[3]).toEqual({ latitud: -34.5962, longitud: -58.3741 });
    expect(puntos[4]).toEqual(DESTINO);
  });

  it("cada punto lleva latitud y longitud juntas y en rango", () => {
    const puntos = generarRecorrido(ORIGEN, DESTINO, 8);

    for (const punto of puntos) {
      expect(typeof punto.latitud).toBe("number");
      expect(typeof punto.longitud).toBe("number");
      expect(punto.latitud).toBeGreaterThanOrEqual(-90);
      expect(punto.latitud).toBeLessThanOrEqual(90);
      expect(punto.longitud).toBeGreaterThanOrEqual(-180);
      expect(punto.longitud).toBeLessThanOrEqual(180);
    }
  });

  it.each([0, 1, 2.5, Number.NaN])(
    "rechaza una cantidad de puntos inválida (%s)",
    (cantidad) => {
      expect(() => generarRecorrido(ORIGEN, DESTINO, cantidad)).toThrow(RangeError);
    }
  );
});

describe("iniciarSimuladorUbicacion", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("envía un punto cada N segundos mientras el conductor está OCUPADO", async () => {
    const { enviar, recorrido, simulador } = crearSimulador();

    await vi.advanceTimersByTimeAsync(0);
    expect(enviar).toHaveBeenCalledTimes(1);
    expect(enviar).toHaveBeenLastCalledWith(recorrido[0]);

    await vi.advanceTimersByTimeAsync(5000);
    expect(enviar).toHaveBeenCalledTimes(2);
    expect(enviar).toHaveBeenLastCalledWith(recorrido[1]);

    await vi.advanceTimersByTimeAsync(5000);
    expect(enviar).toHaveBeenCalledTimes(3);
    expect(enviar).toHaveBeenLastCalledWith(recorrido[2]);

    for (const [punto] of enviar.mock.calls) {
      expect(typeof punto.latitud).toBe("number");
      expect(typeof punto.longitud).toBe("number");
    }

    simulador.detener();
  });

  it("usa cinco segundos entre envíos por defecto", async () => {
    const enviar = vi.fn(async (_punto: PuntoUbicacion) => {});
    const simulador = iniciarSimuladorUbicacion({
      recorrido: generarRecorrido(ORIGEN, DESTINO, 2),
      enviar,
      estaOcupado: () => true,
    });

    await vi.advanceTimersByTimeAsync(0);
    await vi.advanceTimersByTimeAsync(4999);
    expect(enviar).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(1);
    expect(enviar).toHaveBeenCalledTimes(2);

    simulador.detener();
  });

  it("se detiene al terminar el recorrido", async () => {
    const { enviar } = crearSimulador();

    await vi.advanceTimersByTimeAsync(0);
    await vi.advanceTimersByTimeAsync(60_000);

    expect(enviar).toHaveBeenCalledTimes(3);
  });

  it("no envía puntos si el conductor no está OCUPADO", async () => {
    const { enviar } = crearSimulador({ estaOcupado: () => false });

    await vi.advanceTimersByTimeAsync(0);
    await vi.advanceTimersByTimeAsync(20_000);

    expect(enviar).not.toHaveBeenCalled();
  });

  it("deja de enviar cuando el conductor deja de estar OCUPADO", async () => {
    let ocupado = true;
    const { enviar } = crearSimulador({
      recorrido: generarRecorrido(ORIGEN, DESTINO, 10),
      estaOcupado: () => ocupado,
    });

    await vi.advanceTimersByTimeAsync(0);
    expect(enviar).toHaveBeenCalledTimes(1);

    ocupado = false;
    await vi.advanceTimersByTimeAsync(20_000);

    expect(enviar).toHaveBeenCalledTimes(1);
  });

  it("detener corta la transmisión", async () => {
    const { enviar, simulador } = crearSimulador({
      recorrido: generarRecorrido(ORIGEN, DESTINO, 10),
    });

    await vi.advanceTimersByTimeAsync(0);
    expect(enviar).toHaveBeenCalledTimes(1);

    simulador.detener();
    await vi.advanceTimersByTimeAsync(60_000);

    expect(enviar).toHaveBeenCalledTimes(1);
  });

  it("informa un error de envío y continúa con el siguiente punto", async () => {
    const error = new Error("sin red");
    const enviar = vi
      .fn(async (_punto: PuntoUbicacion) => {})
      .mockRejectedValueOnce(error)
      .mockResolvedValue(undefined);
    const alError = vi.fn();
    const simulador = iniciarSimuladorUbicacion({
      recorrido: generarRecorrido(ORIGEN, DESTINO, 3),
      enviar,
      estaOcupado: () => true,
      intervaloMs: 5000,
      alError,
    });

    await vi.advanceTimersByTimeAsync(0);
    expect(alError).toHaveBeenCalledWith(error);
    expect(enviar).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(5000);
    expect(enviar).toHaveBeenCalledTimes(2);

    simulador.detener();
  });
});

function respuestaJson(status: number, cuerpo: unknown): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    statusText: "",
    json: async () => cuerpo,
  } as Response;
}

describe("enviarUbicacionM3", () => {
  it("envía solo latitud y longitud juntas a /api/ubicacion, sin timestamp no soportado", async () => {
    const fetchSimulado = vi
      .fn()
      .mockResolvedValue(
        respuestaJson(200, { enviada: true, ...ORIGEN })
      );

    const resultado = await enviarUbicacionM3(ORIGEN, {
      fetchImpl: fetchSimulado,
    });

    expect(fetchSimulado).toHaveBeenCalledTimes(1);
    const [url, init] = fetchSimulado.mock.calls[0];
    expect(url).toBe("/api/ubicacion");
    expect(init.method).toBe("POST");

    const headers = new Headers(init.headers);
    expect(headers.get("Content-Type")).toBe("application/json");
    expect(JSON.parse(init.body as string)).toEqual(ORIGEN);
    expect(JSON.parse(init.body as string)).not.toHaveProperty("timestamp");
    expect(JSON.parse(init.body as string)).not.toHaveProperty(
      "timestamp_ubicacion"
    );
    expect(resultado).toEqual({ enviada: true, ...ORIGEN });
  });

  it("convierte un error de la ruta en ErrorApi con status y código", async () => {
    const fetchSimulado = vi
      .fn()
      .mockResolvedValue(
        respuestaJson(422, {
          codigo: "CONDUCTOR_NO_HABILITADO",
          mensaje: "El conductor no está habilitado.",
        })
      );

    await expect(
      enviarUbicacionM3(ORIGEN, { fetchImpl: fetchSimulado })
    ).rejects.toMatchObject({
      name: "ErrorApi",
      status: 422,
      codigo: "CONDUCTOR_NO_HABILITADO",
      message: "El conductor no está habilitado.",
    });
  });

  it("lanza ErrorApi con status 0 si no puede conectar con la ruta", async () => {
    const fetchSimulado = vi.fn().mockRejectedValue(new Error("sin red"));

    await expect(
      enviarUbicacionM3(ORIGEN, { fetchImpl: fetchSimulado })
    ).rejects.toMatchObject({
      name: "ErrorApi",
      status: 0,
    });
  });
});

describe("iniciarSimuladorUbicacionActiva", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("envía mientras hay viaje activo y se detiene al perderlo", async () => {
    let ocupado = true;
    const fetchSimulado = vi
      .fn()
      .mockResolvedValue(respuestaJson(200, { enviada: true }));
    const estaOcupado = vi.fn(() => ocupado);

    const simulador = iniciarSimuladorUbicacionActiva({
      recorrido: generarRecorrido(ORIGEN, DESTINO, 10),
      estaOcupado,
      intervaloMs: 5000,
      fetchImpl: fetchSimulado,
    });

    await vi.advanceTimersByTimeAsync(0);
    expect(fetchSimulado).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(5000);
    expect(fetchSimulado).toHaveBeenCalledTimes(2);

    ocupado = false;
    await vi.advanceTimersByTimeAsync(20_000);
    expect(fetchSimulado).toHaveBeenCalledTimes(2);

    simulador.detener();
  });

  it("detener corta los envíos a la ruta", async () => {
    const fetchSimulado = vi
      .fn()
      .mockResolvedValue(respuestaJson(200, { enviada: true }));
    const simulador = iniciarSimuladorUbicacionActiva({
      recorrido: generarRecorrido(ORIGEN, DESTINO, 10),
      estaOcupado: () => true,
      intervaloMs: 5000,
      fetchImpl: fetchSimulado,
    });

    await vi.advanceTimersByTimeAsync(0);
    expect(fetchSimulado).toHaveBeenCalledTimes(1);

    simulador.detener();
    await vi.advanceTimersByTimeAsync(60_000);

    expect(fetchSimulado).toHaveBeenCalledTimes(1);
  });

  it("informa un fallo de la ruta y continúa con el siguiente punto", async () => {
    const fetchSimulado = vi
      .fn()
      .mockResolvedValueOnce(
        respuestaJson(503, {
          codigo: "M3_NO_DISPONIBLE",
          mensaje: "M3 no está disponible.",
        })
      )
      .mockResolvedValue(respuestaJson(200, { enviada: true }));
    const alError = vi.fn();

    const simulador = iniciarSimuladorUbicacionActiva({
      recorrido: generarRecorrido(ORIGEN, DESTINO, 3),
      estaOcupado: () => true,
      intervaloMs: 5000,
      fetchImpl: fetchSimulado,
      alError,
    });

    await vi.advanceTimersByTimeAsync(0);
    expect(alError).toHaveBeenCalledTimes(1);
    expect(alError.mock.calls[0][0]).toMatchObject({
      name: "ErrorApi",
      status: 503,
      codigo: "M3_NO_DISPONIBLE",
    });

    await vi.advanceTimersByTimeAsync(5000);
    expect(fetchSimulado).toHaveBeenCalledTimes(2);

    simulador.detener();
  });
});
