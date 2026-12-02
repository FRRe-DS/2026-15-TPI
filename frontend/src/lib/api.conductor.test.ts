import { describe, it, expect, vi, afterEach } from "vitest";
import {
  obtenerConductor,
  obtenerEstado,
  actualizarEstado,
  obtenerUbicacion,
  listarSolicitudes,
  responderSolicitud,
  calificarCliente,
} from "./api";
import { uid } from "../mocks/ids.mock";

const API = "http://api.test/api/v1";
const opciones = { apiUrl: API, token: "token-de-prueba" };
const calificacionCliente = {
  id_viaje: uid(500),
  id_cliente: uid(501),
  puntaje_cli: 4,
  comentario_cli: "Puntual y amable.",
};

function simularRespuesta(status: number, cuerpo: unknown) {
  const fetchSimulado = vi.fn().mockResolvedValue({
    ok: status >= 200 && status < 300,
    status,
    statusText: "",
    json: async () => cuerpo,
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

describe("obtenerConductor", () => {
  it("consulta el perfil de M3 e incluye los campos de puntaje", async () => {
    const perfil = {
      id: uid(15),
      puntaje_promedio: 4.8,
      cantidad_calificaciones: 42,
    };
    const fetchSimulado = simularRespuesta(200, perfil);

    const resultado = await obtenerConductor(uid(15), opciones);

    const { url, init } = primeraLlamada(fetchSimulado);
    expect(url.pathname).toBe(`/api/v1/conductores/${uid(15)}`);
    expect(init.method).toBe("GET");
    expect(new Headers(init.headers).get("Authorization")).toBe(
      "Bearer token-de-prueba"
    );
    expect(resultado).toEqual(perfil);
  });

  it("conserva null y cero cuando el perfil todavía no tiene calificaciones", async () => {
    const perfil = {
      id: uid(15),
      puntaje_promedio: null,
      cantidad_calificaciones: 0,
    };
    simularRespuesta(200, perfil);

    await expect(obtenerConductor(uid(15), opciones)).resolves.toEqual(perfil);
  });
});

describe("obtenerEstado", () => {
  it("hace GET a /conductores/{id}/estado con el token y devuelve el cuerpo", async () => {
    const cuerpo = {
      id_conductor: uid(15),
      estado: "DISPONIBLE",
      id_vehiculo_activo: uid(3),
      actualizado: "2026-11-10T18:00:00Z",
    };
    const fetchSimulado = simularRespuesta(200, cuerpo);

    const resultado = await obtenerEstado(uid(15), opciones);

    const { url, init } = primeraLlamada(fetchSimulado);
    expect(url.pathname).toBe(`/api/v1/conductores/${uid(15)}/estado`);
    expect(init.method).toBe("GET");
    expect(new Headers(init.headers).get("Authorization")).toBe("Bearer token-de-prueba");
    expect(resultado).toEqual(cuerpo);
  });
});

describe("actualizarEstado", () => {
  it("hace PATCH a /conductores/{id}/estado con solo los campos indicados", async () => {
    const fetchSimulado = simularRespuesta(200, { id_conductor: uid(15), estado: "DISPONIBLE" });

    await actualizarEstado(uid(15), { estado: "DISPONIBLE" }, opciones);

    const { url, init } = primeraLlamada(fetchSimulado);
    expect(url.pathname).toBe(`/api/v1/conductores/${uid(15)}/estado`);
    expect(init.method).toBe("PATCH");
    expect(new Headers(init.headers).get("Content-Type")).toBe("application/json");
    expect(JSON.parse(init.body as string)).toEqual({ estado: "DISPONIBLE" });
  });

  it("envía latitud y longitud juntas cuando se informa la ubicación", async () => {
    const fetchSimulado = simularRespuesta(200, {});

    await actualizarEstado(uid(15), { latitud: -34.6, longitud: -58.4 }, opciones);

    const { init } = primeraLlamada(fetchSimulado);
    expect(JSON.parse(init.body as string)).toEqual({ latitud: -34.6, longitud: -58.4 });
  });

  it("acepta OCUPADO como permite el contrato 3.0.1 tras una aceptación confirmada", async () => {
    const fetchSimulado = simularRespuesta(200, {
      id_conductor: uid(15),
      estado: "OCUPADO",
      actualizado: "2026-11-10T18:44:10Z",
    });

    const resultado = await actualizarEstado(uid(15), { estado: "OCUPADO" }, opciones);

    const { init } = primeraLlamada(fetchSimulado);
    expect(JSON.parse(init.body as string)).toEqual({ estado: "OCUPADO" });
    expect(resultado.estado).toBe("OCUPADO");
  });

  it.each([{ latitud: -34.6 }, { longitud: -58.4 }])(
    "no llama a la API si falta la coordenada par (%o)",
    async (cambios) => {
      const fetchSimulado = simularRespuesta(200, {});

      await expect(
        actualizarEstado(uid(15), cambios, opciones)
      ).rejects.toMatchObject({
        name: "ErrorApi",
        status: 400,
        codigo: "COORDENADAS_INCOMPLETAS",
      });
      expect(fetchSimulado).not.toHaveBeenCalled();
    }
  );

  it.each([
    { latitud: -91, longitud: -58.4 },
    { latitud: -34.6, longitud: 181 },
    { latitud: Number.NaN, longitud: -58.4 },
  ])(
    "no llama a la API con coordenadas fuera de rango o no finitas (%o)",
    async (cambios) => {
      const fetchSimulado = simularRespuesta(200, {});

      await expect(
        actualizarEstado(uid(15), cambios, opciones)
      ).rejects.toMatchObject({
        name: "ErrorApi",
        status: 400,
        codigo: "COORDENADAS_INVALIDAS",
      });
      expect(fetchSimulado).not.toHaveBeenCalled();
    }
  );

  it("lanza ErrorApi con el código CONDUCTOR_NO_HABILITADO ante un 422", async () => {
    simularRespuesta(422, {
      codigo: "CONDUCTOR_NO_HABILITADO",
      mensaje: "El conductor no está habilitado.",
    });

    await expect(actualizarEstado(uid(15), { estado: "DISPONIBLE" }, opciones)).rejects.toMatchObject({
      name: "ErrorApi",
      status: 422,
      codigo: "CONDUCTOR_NO_HABILITADO",
    });
  });
});

describe("obtenerUbicacion", () => {
    it("hace GET a /conductores/{id}/ubicacion y devuelve los campos null tal cual", async () => {
      const cuerpo = { id_conductor: uid(15), latitud: null, longitud: null, fecha_act_ubic: null };
      const fetchSimulado = simularRespuesta(200, cuerpo);
  
      const resultado = await obtenerUbicacion(uid(15), opciones);
  
      const { url, init } = primeraLlamada(fetchSimulado);
      expect(url.pathname).toBe(`/api/v1/conductores/${uid(15)}/ubicacion`);
      expect(init.method).toBe("GET");
      expect(resultado).toEqual(cuerpo);
    });

    it("conserva la fecha UTC devuelta por M3 sin recalcularla", async () => {
      const cuerpo = {
        id_conductor: uid(15),
        latitud: -27.4511,
        longitud: -58.9867,
        fecha_act_ubic: "2026-11-02T01:30:00Z",
      };
      const fetchSimulado = simularRespuesta(200, cuerpo);

      const resultado = await obtenerUbicacion(uid(15), opciones);

      const { url } = primeraLlamada(fetchSimulado);
      expect(url.pathname).toBe(`/api/v1/conductores/${uid(15)}/ubicacion`);
      expect(resultado).toEqual(cuerpo);
      expect(resultado.fecha_act_ubic).toMatch(/Z$/);
    });
  });

  describe("listarSolicitudes", () => {
    it("hace GET a /conductores/{id}/solicitudes sin filtro", async () => {
      const fetchSimulado = simularRespuesta(200, []);
  
      await listarSolicitudes(uid(15), opciones);
  
      const { url } = primeraLlamada(fetchSimulado);
      expect(url.pathname).toBe(`/api/v1/conductores/${uid(15)}/solicitudes`);
      expect(url.search).toBe("");
    });
  
    it("envía el filtro estado como parámetro de consulta", async () => {
      const fetchSimulado = simularRespuesta(200, []);
  
      await listarSolicitudes(uid(15), { ...opciones, estado: "PENDIENTE" });
  
      const { url } = primeraLlamada(fetchSimulado);
      expect(url.searchParams.get("estado")).toBe("PENDIENTE");
    });
  });
  
  describe("responderSolicitud", () => {
    it("hace POST a /solicitudes/{id} con respuesta y hora_rta", async () => {
      const fetchSimulado = simularRespuesta(200, { id: uid(340), estado: "ACEPTADO" });
      const cuerpo = { respuesta: "ACEPTADO" as const, hora_rta: "2026-11-10T18:44:10Z" };
  
      await responderSolicitud(uid(340), cuerpo, opciones);
  
      const { url, init } = primeraLlamada(fetchSimulado);
      expect(url.pathname).toBe(`/api/v1/solicitudes/${uid(340)}`);
      expect(init.method).toBe("POST");
      expect(JSON.parse(init.body as string)).toEqual(cuerpo);
    });
  
    it.each([409, 410])("lanza ErrorApi con el status %i y el código del servidor", async (status) => {
      simularRespuesta(status, { codigo: "CODIGO_DE_PRUEBA", mensaje: "Mensaje de prueba" });
  
      await expect(
        responderSolicitud(uid(340), { respuesta: "ACEPTADO", hora_rta: "2026-11-10T18:44:10Z" }, opciones)
      ).rejects.toMatchObject({ name: "ErrorApi", status, codigo: "CODIGO_DE_PRUEBA" });
    });
  });
  
  describe("calificarCliente", () => {
    it("envía la calificación al endpoint M3 con el cuerpo del contrato", async () => {
      const respuesta = {
        id: uid(502),
        id_viaje: calificacionCliente.id_viaje,
        id_conductor: uid(15),
        id_cliente: calificacionCliente.id_cliente,
        puntaje_cli: calificacionCliente.puntaje_cli,
        comentario_cli: calificacionCliente.comentario_cli,
        fecha: "2026-11-30T12:00:00Z",
      };
      const fetchSimulado = simularRespuesta(201, respuesta);

      await expect(
        calificarCliente(uid(15), calificacionCliente, opciones)
      ).resolves.toEqual(respuesta);

      const { url, init } = primeraLlamada(fetchSimulado);
      expect(url.pathname).toBe(
        `/api/v1/conductores/${uid(15)}/calificaciones-cliente`
      );
      expect(init.method).toBe("POST");
      expect(new Headers(init.headers).get("Authorization")).toBe(
        "Bearer token-de-prueba"
      );
      expect(JSON.parse(init.body as string)).toEqual(calificacionCliente);
    });

    it("permite reintentar la misma calificación con el mismo cuerpo", async () => {
      const fetchSimulado = vi
        .fn()
        .mockResolvedValue({
          ok: true,
          status: 201,
          statusText: "",
          json: async () => ({ id: uid(502), ...calificacionCliente }),
        });
      vi.stubGlobal("fetch", fetchSimulado);

      await calificarCliente(uid(15), calificacionCliente, opciones);
      await calificarCliente(uid(15), calificacionCliente, opciones);

      expect(fetchSimulado).toHaveBeenCalledTimes(2);
      expect(fetchSimulado.mock.calls.map(([, init]) => JSON.parse((init as RequestInit).body as string))).toEqual([
        calificacionCliente,
        calificacionCliente,
      ]);
    });

    it("expone un conflicto de calificación duplicada sin ocultar el error M3", async () => {
      simularRespuesta(409, {
        codigo: "CALIFICACION_DUPLICADA",
        mensaje: "El viaje ya fue calificado con otros datos.",
      });

      await expect(
        calificarCliente(uid(15), calificacionCliente, opciones)
      ).rejects.toMatchObject({
        name: "ErrorApi",
        status: 409,
        codigo: "CALIFICACION_DUPLICADA",
      });
    });

    it.each([0, 6, 2.5])("rechaza localmente un puntaje inválido: %s", async (puntaje_cli) => {
      const fetchSimulado = simularRespuesta(201, {});

      await expect(
        calificarCliente(uid(15), { ...calificacionCliente, puntaje_cli }, opciones)
      ).rejects.toMatchObject({ name: "ErrorApi", status: 400, codigo: "DATOS_INVALIDOS" });
      expect(fetchSimulado).not.toHaveBeenCalled();
    });

    it("rechaza un comentario de más de 500 caracteres", async () => {
      const fetchSimulado = simularRespuesta(201, {});

      await expect(
        calificarCliente(
          uid(15),
          { ...calificacionCliente, comentario_cli: "x".repeat(501) },
          opciones
        )
      ).rejects.toMatchObject({ name: "ErrorApi", status: 400, codigo: "DATOS_INVALIDOS" });
      expect(fetchSimulado).not.toHaveBeenCalled();
    });

    it("cuenta puntos de código para el límite del comentario", async () => {
      const fetchSimulado = simularRespuesta(201, {});
      const comentario_cli = "👍".repeat(500);

      await calificarCliente(uid(15), { ...calificacionCliente, comentario_cli }, opciones);
      await expect(calificarCliente(uid(15), {
        ...calificacionCliente, comentario_cli: comentario_cli + "👍",
      }, opciones)).rejects.toMatchObject({ codigo: "DATOS_INVALIDOS" });
      expect(fetchSimulado).toHaveBeenCalledTimes(1);
    });

    it("rechaza un comentario que no sea texto", async () => {
      const fetchSimulado = simularRespuesta(201, {});
      await expect(calificarCliente(uid(15), {
        ...calificacionCliente, comentario_cli: 123 as unknown as string,
      }, opciones)).rejects.toMatchObject({ codigo: "DATOS_INVALIDOS" });
      expect(fetchSimulado).not.toHaveBeenCalled();
    });

    it("no hace llamadas si conductor, viaje o cliente no tienen UUID válido", async () => {
      const fetchSimulado = simularRespuesta(201, {});

      await expect(
        calificarCliente("15", calificacionCliente, opciones)
      ).rejects.toMatchObject({ codigo: "ID_INVALIDO" });
      await expect(
        calificarCliente(uid(15), { ...calificacionCliente, id_viaje: "viaje" }, opciones)
      ).rejects.toMatchObject({ codigo: "ID_INVALIDO" });
      await expect(
        calificarCliente(uid(15), { ...calificacionCliente, id_cliente: "cliente" }, opciones)
      ).rejects.toMatchObject({ codigo: "ID_INVALIDO" });
      expect(fetchSimulado).not.toHaveBeenCalled();
    });
  });

  describe("ids que no son UUID", () => {
    it.each(["../conductores/x/estado", "340", "a/b", ""])(
      "no llama a la API si el id de la solicitud es %j",
      async (id) => {
        const fetchSimulado = simularRespuesta(200, {});

        await expect(
          responderSolicitud(id, { respuesta: "ACEPTADO", hora_rta: "2026-11-10T18:44:10Z" }, opciones)
        ).rejects.toMatchObject({ name: "ErrorApi", status: 400, codigo: "ID_INVALIDO" });
        expect(fetchSimulado).not.toHaveBeenCalled();
      }
    );

    it("no llama a la API si el id del conductor no es un UUID", async () => {
      const fetchSimulado = simularRespuesta(200, {});

      await expect(obtenerEstado("15", opciones)).rejects.toMatchObject({
        name: "ErrorApi",
        status: 400,
        codigo: "ID_INVALIDO",
      });
      expect(fetchSimulado).not.toHaveBeenCalled();
    });
  });

  describe("errores comunes del cliente", () => {
    it.each([401, 403, 404, 409, 410, 422])(
      "convierte un %i en ErrorApi con {codigo, mensaje}",
      async (status) => {
        simularRespuesta(status, { codigo: "CODIGO_DE_PRUEBA", mensaje: "Mensaje de prueba" });
  
        await expect(obtenerEstado(uid(15), opciones)).rejects.toMatchObject({
          name: "ErrorApi",
          status,
          codigo: "CODIGO_DE_PRUEBA",
          message: "Mensaje de prueba",
        });
      }
    );
  
    it("lanza ErrorApi con status 0 si falla la conexión", async () => {
      vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("sin red")));
  
      await expect(obtenerEstado(uid(15), opciones)).rejects.toMatchObject({
        name: "ErrorApi",
        status: 0,
      });
    });
  });