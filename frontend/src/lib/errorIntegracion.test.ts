import { describe, expect, it } from "vitest";
import { leerRetryAfter, mensajeErrorIntegracion, normalizarError } from "./errorIntegracion";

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

describe("mensajeErrorIntegracion", () => {
  const base = {
    modulo: "M6" as const, status: 429, codigo: null, incierto: false,
    mensaje: "Se alcanzó el límite.",
  };

  it("muestra la hora de reintento en hora argentina de 24 horas, sin depender de la zona del servidor", () => {
    const texto = mensajeErrorIntegracion({ ...base, reintentarDesde: Date.UTC(2026, 11, 2, 17, 1, 5) });

    expect(texto).toContain("14:01:05");
  });

  it("distingue la mañana de la tarde", () => {
    const manana = mensajeErrorIntegracion({ ...base, reintentarDesde: Date.UTC(2026, 11, 2, 8, 1, 5) });
    const tarde = mensajeErrorIntegracion({ ...base, reintentarDesde: Date.UTC(2026, 11, 2, 20, 1, 5) });

    expect(manana).toContain("05:01:05");
    expect(tarde).toContain("17:01:05");
  });

  it("no agrega hora si no hay espera", () => {
    expect(mensajeErrorIntegracion({ ...base, reintentarDesde: null })).toBe("Se alcanzó el límite.");
  });
});

describe("normalizarError: errores que no salieron al servicio", () => {
  it.each(["M5_NO_CONFIGURADO", "TOKEN_REQUERIDO"])("%s no es incierto", (codigo) => {
    const error = Object.assign(new Error("x"), { status: 0, codigo });

    expect(normalizarError(error, "M5").incierto).toBe(false);
  });
});
