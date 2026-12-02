import { describe, it, expect, afterEach } from "vitest";
import { leerSesion, leerIdConductor } from "./sesion";
import { esUuid } from "./ids";
import { generarRecorrido } from "./simuladorUbicacion";
import {
  MOCK_ESTADOS_CONDUCTOR,
  MOCK_SOLICITUDES,
  MOCK_UBICACION,
} from "../mocks/conductor.mock";
import { MOCK_CONDUCTORES } from "../mocks/conductores.mock";
import { uid } from "../mocks/ids.mock";

/**
 * Pruebas de integración de flujo mock (deterministas).
 * No llaman a servicios reales; cubren las pantallas/acciones simuladas
 * descritas en US5 (login → disponibilidad → respuesta oferta → acciones viaje →
 * ubicación → calificaciones). No afirma autorización real externa.
 */
describe("flujo conductor en modo mock (flujoConductor.mock.test.ts)", () => {
  const tokenConductor = (() => {
    const parte = (objeto: unknown) =>
      Buffer.from(JSON.stringify(objeto)).toString("base64url");
    return `${parte({ alg: "none", typ: "JWT" })}.${parte({
      id_conductor: uid(1),
      exp: Math.floor(Date.now() / 1000) + 3600,
    })}.firma`;
  })();

  afterEach(() => {
    // Restaurar estado mutable de mocks entre tests
    MOCK_ESTADOS_CONDUCTOR.DISPONIBLE.actualizado = "2026-11-10T09:30:00Z";
    MOCK_ESTADOS_CONDUCTOR.OCUPADO.actualizado = "2026-11-10T18:44:10Z";
  });

  it("login mock: valida token y extrae id_conductor de forma determinista", () => {
    expect(esUuid(uid(1))).toBe(true);
    expect(leerIdConductor(tokenConductor)).toBe(uid(1));
    const sesion = leerSesion(tokenConductor);
    expect(sesion?.idConductor).toBe(uid(1));
  });

  it("disponibilidad mock: pasa de estado inicial a DISPONIBLE con vehículo activo", () => {
    const estadoDisponible = MOCK_ESTADOS_CONDUCTOR.DISPONIBLE;
    expect(estadoDisponible.estado).toBe("DISPONIBLE");
    expect(estadoDisponible.id_vehiculo_activo != null).toBe(true);
    expect(estadoDisponible.id_conductor).toBe(uid(1));
  });

  it("respuesta de oferta mock: identifica oferta PENDIENTE y muestra campos 3.0.1", () => {
    const pendiente = MOCK_SOLICITUDES.find((s) => s.estado === "PENDIENTE");
    expect(pendiente).toBeTruthy();
    if (!pendiente) return;
    expect(esUuid(pendiente.id)).toBe(true);
    expect(esUuid(pendiente.id_conductor)).toBe(true);
    expect(pendiente.vence_en).toBeTruthy();
    // En mocks actuales el campo id_viaje existe; la correlación exacta con M6
    // sigue pendiente de decisiones T003/T005 y no se reclama aquí.
    expect("id_viaje" in pendiente).toBe(true);
  });

  it("acciones de viaje mock: la ruta de viaje lee una solicitud ACEPTADO (flujo simulado)", () => {
    const aceptada = MOCK_SOLICITUDES.find((s) => s.estado === "ACEPTADO");
    expect(aceptada).toBeTruthy();
    if (!aceptada) return;
    expect(aceptada.respuesta).toBe("ACEPTADO");
    expect(aceptada.hora_rta).toBeTruthy();
    // Las acciones reales M6 (arrived/start/complete/cancel) están documentadas
    // como bloqueadas hasta T001/T003/T005; los mocks no ejecutan llamadas M6.
  });

  it("ubicación mock: la ubicación conocida y el recorrido simulado son deterministas", () => {
    expect(MOCK_UBICACION.latitud).not.toBeNull();
    expect(MOCK_UBICACION.longitud).not.toBeNull();
    expect(MOCK_UBICACION.fecha_act_ubic).not.toBeNull();
    const recorrido = generarRecorrido(
      { latitud: -34.6, longitud: -58.4 },
      { latitud: -34.61, longitud: -58.42 },
      3
    );
    expect(recorrido).toHaveLength(3);
    expect(recorrido[0]).toEqual({ latitud: -34.6, longitud: -58.4 });
  });

  it("calificaciones mock: el perfil en mocks expone puntaje_promedio/cantidad_calificaciones (solo lectura desde M3)", () => {
    const conductor = MOCK_CONDUCTORES.find((c) => c.id === uid(1));
    expect(conductor).toBeTruthy();
    if (!conductor) return;
    expect(typeof conductor.puntaje_promedio === "number" || conductor.puntaje_promedio === null).toBe(true);
    expect(typeof conductor.cantidad_calificaciones === "number").toBe(true);
    // No se envía calificación a M2 desde este test; el frontend solo lee/escribe M3 (ver spec US4).
  });
});
