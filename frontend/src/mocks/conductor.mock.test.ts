import { describe, it, expect } from "vitest";
import {
  MOCK_ESTADOS_CONDUCTOR,
  MOCK_SOLICITUDES,
  MOCK_UBICACION,
  MOCK_UBICACION_DESCONOCIDA,
  MOCK_VIAJES,
} from "./conductor.mock";
import { uid } from "./ids.mock";
import type { EstadoOperativo, EstadoSolicitud } from "../lib/tipos";

const ESTADOS_OPERATIVOS: EstadoOperativo[] = [
  "DESCONECTADO",
  "CONECTADO",
  "DISPONIBLE",
  "OCUPADO",
];

const ESTADOS_SOLICITUD: EstadoSolicitud[] = [
  "PENDIENTE",
  "ACEPTADO",
  "RECHAZADO",
  "VENCIDA",
];

describe("MOCK_ESTADOS_CONDUCTOR", () => {
  it.each(ESTADOS_OPERATIVOS)("incluye el estado %s", (estado) => {
    expect(MOCK_ESTADOS_CONDUCTOR[estado].estado).toBe(estado);
  });

  it("DISPONIBLE y OCUPADO tienen vehículo activo, como exige el contrato", () => {
    expect(MOCK_ESTADOS_CONDUCTOR.DISPONIBLE.id_vehiculo_activo != null).toBe(true);
    expect(MOCK_ESTADOS_CONDUCTOR.OCUPADO.id_vehiculo_activo != null).toBe(true);
  });
});

describe("MOCK_SOLICITUDES", () => {
  it.each(ESTADOS_SOLICITUD)("incluye una solicitud en estado %s", (estado) => {
    expect(MOCK_SOLICITUDES.some((s) => s.estado === estado)).toBe(true);
  });

  it("cada solicitud tiene un id único y una fecha de vencimiento", () => {
    const ids = MOCK_SOLICITUDES.map((s) => s.id);

    expect(new Set(ids).size).toBe(ids.length);
    MOCK_SOLICITUDES.forEach((s) => {
      expect(s.vence_en).toBeTruthy();
    });
  });

  it("las ACEPTADO y RECHAZADO traen respuesta y hora_rta coherentes", () => {
    const respondidas = MOCK_SOLICITUDES.filter(
      (s) => s.estado === "ACEPTADO" || s.estado === "RECHAZADO"
    );

    expect(respondidas.length).toBeGreaterThan(0);
    respondidas.forEach((s) => {
      expect(s.respuesta).toBe(s.estado);
      expect(s.hora_rta).toBeTruthy();
    });
  });

  it("las PENDIENTE todavía no tienen respuesta", () => {
    const pendientes = MOCK_SOLICITUDES.filter((s) => s.estado === "PENDIENTE");
    pendientes.forEach((s) => {
      expect(s.respuesta ?? null).toBeNull();
      expect(Date.parse(s.vence_en)).toBeGreaterThan(Date.now());
    });
  });
});

describe("MOCK_VIAJES (T020)", () => {
  it("incluye las cinco etapas del viaje y no inventa datos M6 de producción", () => {
    expect(Object.values(MOCK_VIAJES).map((viaje) => viaje.etapa)).toEqual([
      "aceptado",
      "llegada",
      "en_curso",
      "completado",
      "cancelado",
    ]);
    expect(MOCK_VIAJES.aceptado.oferta_id).toBe(MOCK_SOLICITUDES[0].oferta_id);
    expect(MOCK_VIAJES.aceptado.id_viaje).toBe(MOCK_SOLICITUDES[0].id_viaje);
    expect(MOCK_VIAJES.aceptado.id_cliente).toBe(uid(501));
    expect(JSON.stringify(MOCK_VIAJES)).not.toMatch(
      /verificationToken|distanceKm|reason/i,
    );
  });
});

describe("ubicación simulada", () => {
  it("MOCK_UBICACION informa latitud, longitud y fecha dentro de rango", () => {
    expect(MOCK_UBICACION.latitud).not.toBeNull();
    expect(MOCK_UBICACION.longitud).not.toBeNull();
    expect(MOCK_UBICACION.fecha_act_ubic).not.toBeNull();
    expect(Math.abs(MOCK_UBICACION.latitud as number)).toBeLessThanOrEqual(90);
    expect(Math.abs(MOCK_UBICACION.longitud as number)).toBeLessThanOrEqual(180);
  });

  it("MOCK_UBICACION_DESCONOCIDA trae los tres campos en null", () => {
    expect(MOCK_UBICACION_DESCONOCIDA.latitud).toBeNull();
    expect(MOCK_UBICACION_DESCONOCIDA.longitud).toBeNull();
    expect(MOCK_UBICACION_DESCONOCIDA.fecha_act_ubic).toBeNull();
  });
});

describe("fixtures mock M3/M5/M6 independientes (T035/T036)", () => {
  it("expone respuestas M3 de éxito y error deterministas", async () => {
    const mod = await import("./conductor.mock");

    expect(mod.MOCK_M3_RESPUESTAS.estado.ok).toBe(true);
    expect(mod.MOCK_M3_RESPUESTAS.estado.datos.estado).toBeTruthy();
    expect(mod.MOCK_M3_RESPUESTAS.error422).toMatchObject({
      ok: false,
      status: 422,
      codigo: "CONDUCTOR_NO_HABILITADO",
    });
  });

  it("expone respuestas M5 simuladas sin afirmar autorización real", async () => {
    const mod = await import("./conductor.mock");

    expect(mod.MOCK_M5_RESPUESTAS.aceptar).toMatchObject({
      ok: true,
      status: 200,
    });
    expect(typeof mod.MOCK_M5_RESPUESTAS.aceptar.datos.repetida).toBe("boolean");
    for (const status of [401, 403, 409, 410, 429, 503] as const) {
      expect(mod.MOCK_M5_RESPUESTAS.errores[status]).toMatchObject({
        ok: false,
        status,
      });
    }
  });

  it("expone respuestas M6 simuladas sin afirmar autorización real", async () => {
    const mod = await import("./conductor.mock");

    expect(mod.MOCK_M6_RESPUESTAS.arrived.datos.state).toBe("DRIVER_ARRIVED");
    expect(mod.MOCK_M6_RESPUESTAS.start.datos.state).toBe("IN_PROGRESS");
    expect(mod.MOCK_M6_RESPUESTAS.complete.datos.state).toBe("COMPLETED");
    expect(mod.MOCK_M6_RESPUESTAS.cancel.datos.state).toBe("CANCELLED");
    for (const status of [401, 403, 404, 409, 412, 503] as const) {
      expect(mod.MOCK_M6_RESPUESTAS.errores[status]).toMatchObject({
        ok: false,
        status,
      });
    }
  });
});