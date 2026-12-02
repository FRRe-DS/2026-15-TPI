import { describe, expect, it } from "vitest";
import { leerRetryAfter, normalizarError } from "./errorIntegracion";

describe("errores serializables de integración", () => {
  it.each([
    [400, "VALIDATION", false],
    [401, "UNAUTHORIZED", false],
    [403, "FORBIDDEN", false],
    [404, "TRIP_NOT_FOUND", false],
    [409, "REQUEST_IN_PROGRESS", true],
    [410, "OFERTA_VENCIDA", false],
    [412, "PRECONDITION_FAILED", false],
    [422, "IDEMPOTENCY_KEY_REUSED", false],
    [429, "TOO_MANY_REQUESTS", false],
    [503, "DEPENDENCY_UNAVAILABLE", true],
    [0, "TIEMPO_AGOTADO", true],
  ])("conserva estado %i y código %s sin exponer el detalle", (status, codigo, incierto) => {
    const error = Object.assign(new Error("URL privada y token secreto"), { status, codigo });
    const resultado = normalizarError(error, "M6");
    expect(JSON.parse(JSON.stringify(resultado))).toEqual(resultado);
    expect(resultado).toMatchObject({ modulo: "M6", status: status || null, codigo, incierto });
    expect(resultado.mensaje).not.toMatch(/privada|secreto/);
  });

  it("conserva el código y motivo documentados de conflicto de M5", () => {
    const error = Object.assign(new Error("Interno"), {
      name: "ErrorM5", status: 409, codigo: "solicitud_no_disponible", motivo: "ya_asignada",
    });
    expect(normalizarError(error, "frontend")).toMatchObject({
      modulo: "M5", status: 409, codigo: "solicitud_no_disponible", motivo: "ya_asignada",
    });
  });

  it("interpreta Retry-After como segundos o fecha y omite encabezados ajenos", () => {
    const ahora = Date.now();
    const enSegundos = leerRetryAfter(new Response(null, { status: 429, headers: { "Retry-After": "60" } }));
    expect(enSegundos).toBeGreaterThanOrEqual(ahora + 60_000);

    const fecha = new Date(ahora + 120_000).toUTCString();
    expect(leerRetryAfter(new Response(null, { status: 503, headers: { "Retry-After": fecha } }))).toBe(Date.parse(fecha));
    expect(leerRetryAfter(new Response(null, { status: 400, headers: { "Retry-After": "60" } }))).toBeUndefined();
  });
});
