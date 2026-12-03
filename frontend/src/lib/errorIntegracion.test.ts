import { describe, expect, it, vi } from "vitest";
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

  it.each([
    ["60", 60], ["900", 900], ["86400", 900], ["9".repeat(330), 900],
    ["0", undefined], ["-60", undefined], ["1.5", undefined], ["Infinity", undefined],
    ["NaN", undefined], ["2026-12-02", undefined], ["Wed, 30 Feb 2026 17:00:00 GMT", undefined],
    ["mañana", undefined], [undefined, undefined],
  ])("valida y limita Retry-After %s", (valor, esperado) => {
    const headers = valor === undefined ? undefined : { "Retry-After": valor };
    expect(leerRetryAfter(new Response(null, { status: 429, headers }))).toBe(esperado);
  });

  it("usa Date de la respuesta al interpretar una fecha HTTP con relojes desfasados", () => {
    const date = "Wed, 02 Dec 2026 17:00:00 GMT";
    const leer = (valor: string) => leerRetryAfter(new Response(null, {
      status: 503, headers: { Date: date, "Retry-After": valor },
    }));
    expect(leer("Wed, 02 Dec 2026 17:02:00 GMT")).toBe(120);
    expect(leer("Wednesday, 02-Dec-26 17:02:00 GMT")).toBe(120);
    expect(leer("Wed Dec  2 17:02:00 2026")).toBe(120);
    expect(leer("Thu, 03 Dec 2026 17:00:00 GMT")).toBe(900);
    expect(leer(date)).toBeUndefined();
    expect(leer("Wed, 02 Dec 2026 16:59:59 GMT")).toBeUndefined();
    expect(leerRetryAfter(new Response(null, { status: 400, headers: { "Retry-After": "60" } }))).toBeUndefined();
  });

  it("usa el reloj local del servidor si Date no está disponible", () => {
    const ahora = Date.parse("Wed, 02 Dec 2026 17:00:00 GMT");
    const reloj = vi.spyOn(Date, "now").mockReturnValue(ahora);
    try {
      expect(leerRetryAfter(new Response(null, {
        status: 503, headers: { "Retry-After": "Wed, 02 Dec 2026 17:01:00 GMT" },
      }))).toBe(60);
    } finally {
      reloj.mockRestore();
    }
  });
});

describe("mensajeErrorIntegracion", () => {
  const base = {
    modulo: "M6" as const, status: 429, codigo: null, incierto: false,
    mensaje: "Se alcanzó el límite.",
  };

  it("muestra la hora de reintento en hora argentina de 24 horas, sin depender de la zona del servidor", () => {
    const texto = mensajeErrorIntegracion({ ...base, reintentarEnSegundos: 60 }, Date.UTC(2026, 11, 2, 17, 1, 5));

    expect(texto).toContain("14:01:05");
  });

  it("distingue la mañana de la tarde", () => {
    const manana = mensajeErrorIntegracion({ ...base, reintentarEnSegundos: 60 }, Date.UTC(2026, 11, 2, 8, 1, 5));
    const tarde = mensajeErrorIntegracion({ ...base, reintentarEnSegundos: 60 }, Date.UTC(2026, 11, 2, 20, 1, 5));

    expect(manana).toContain("05:01:05");
    expect(tarde).toContain("17:01:05");
  });

  it("no agrega hora si no hay espera", () => {
    expect(mensajeErrorIntegracion({ ...base, reintentarEnSegundos: null })).toBe("Se alcanzó el límite.");
  });
});

describe("normalizarError: errores que no salieron al servicio", () => {
  it.each(["M5_NO_CONFIGURADO", "TOKEN_REQUERIDO"])("%s no es incierto", (codigo) => {
    const error = Object.assign(new Error("x"), { status: 0, codigo });

    expect(normalizarError(error, "M5").incierto).toBe(false);
  });
});
