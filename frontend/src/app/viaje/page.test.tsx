import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import Page from "./page";
import * as apiM6Module from "../../lib/api.m6";
import * as credencialM6Module from "../../lib/credencialM6";
import { NOMBRE_COOKIE_SESION } from "../../lib/sesion";
import { MOCK_UBICACION } from "../../mocks/conductor.mock";
import { uid } from "../../mocks/ids.mock";

vi.mock("next/dist/compiled/server-only", () => ({}));

const { cookiesMock, getCookieMock, redirectMock, pushMock } = vi.hoisted(
  () => ({
    cookiesMock: vi.fn(),
    getCookieMock: vi.fn(),
    redirectMock: vi.fn(),
    pushMock: vi.fn(),
  }),
);

vi.mock("next/headers", () => ({
  cookies: cookiesMock,
}));

vi.mock("next/navigation", () => ({
  redirect: redirectMock,
  useRouter: () => ({ push: pushMock, replace: vi.fn() }),
}));

function crearToken(payload: Record<string, unknown>): string {
  const parte = (objeto: unknown) =>
    Buffer.from(JSON.stringify(objeto)).toString("base64url");
  return `${parte({ alg: "none", typ: "JWT" })}.${parte(payload)}.firma`;
}

const segundosAhora = () => Math.floor(Date.now() / 1000);

const tokenVigente = () =>
  crearToken({ id_conductor: uid(1), exp: segundosAhora() + 300 });

function simularCookie(token: string | null) {
  getCookieMock.mockImplementation((nombre: string) =>
    token !== null && nombre === NOMBRE_COOKIE_SESION
      ? { name: nombre, value: token }
      : undefined,
  );
  cookiesMock.mockResolvedValue({ get: getCookieMock });
}

function aceptacionVerificada(
  overrides: Partial<credencialM6Module.OfertaAceptadaVerificada> = {},
): credencialM6Module.OfertaAceptadaVerificada {
  return {
    oferta_id: uid(101),
    solicitud_id: uid(201),
    id_conductor: uid(1),
    ...overrides,
  };
}

function viajeM6(overrides: Partial<apiM6Module.ViajeM6> = {}) {
  return {
    id: uid(9001),
    requestId: uid(201),
    state: "IN_PROGRESS" as const,
    clientId: uid(501),
    driverId: uid(1),
    originAddress: "Origen M6",
    destinationAddress: "Destino M6",
    ...overrides,
  };
}

function mockAceptacionVerificada(
  overrides: Partial<credencialM6Module.OfertaAceptadaVerificada> = {},
) {
  return vi
    .spyOn(credencialM6Module, "verificarOfertaAceptadaM5")
    .mockResolvedValue(aceptacionVerificada(overrides));
}

describe("Página de Viaje (Server Component)", () => {
  const originalUseMock = process.env.USE_MOCK;

  beforeEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
    process.env.USE_MOCK = originalUseMock;
    vi.resetAllMocks();
  });

  it("en modo mock (USE_MOCK=true) renderiza el viaje simulado sin llamar a la API", async () => {
    process.env.USE_MOCK = "true";

    const pagina = await Page();
    render(pagina);

    expect(screen.getByText(/Viaje #00005521/i)).toBeInTheDocument();
    expect(screen.getByText("Oferta aceptada")).toBeInTheDocument();
    expect(screen.getByText(/Laura Gómez/i)).toBeInTheDocument();
    expect(screen.getByText("Ubicación actual")).toBeInTheDocument();
    expect(screen.getByText(String(MOCK_UBICACION.latitud))).toBeInTheDocument();
    expect(screen.getByText(String(MOCK_UBICACION.longitud))).toBeInTheDocument();
  });

  it("abre el viaje asociado por id_viaje a la oferta aceptada, no por el ID de oferta", async () => {
    process.env.USE_MOCK = "true";

    const pagina = await Page({
      searchParams: Promise.resolve({ oferta: uid(340) }),
    });
    render(pagina);

    expect(screen.getByText(/Viaje #00005521/i)).toBeInTheDocument();
    expect(screen.queryByText(/Viaje #00000340/i)).not.toBeInTheDocument();
    expect(screen.getByText("Ubicación actual")).toBeInTheDocument();
  });

  it("no abre un viaje para una oferta pendiente", async () => {
    process.env.USE_MOCK = "true";

    const pagina = await Page({
      searchParams: Promise.resolve({ oferta: uid(341) }),
    });
    render(pagina);

    expect(screen.getByText("Sin viaje en curso")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /registrar llegada/i })).not.toBeInTheDocument();
  });

  it("no presenta token QR, distancia ni motivo mock como datos reales", async () => {
    process.env.USE_MOCK = "true";
    render(await Page());

    expect(screen.queryByText(/verificationToken|distanceKm|motivo/i)).not.toBeInTheDocument();
  });

  it("no muestra otro viaje si la oferta solicitada no existe", async () => {
    process.env.USE_MOCK = "true";

    const pagina = await Page({
      searchParams: Promise.resolve({ oferta: uid(999) }),
    });
    render(pagina);

    expect(screen.getByText("Sin viaje en curso")).toBeInTheDocument();
    expect(screen.queryByText(/Viaje #00005521/i)).not.toBeInTheDocument();
  });

  it("sin sesión en modo real redirige a /login", async () => {
    process.env.USE_MOCK = "false";
    simularCookie(null);
    redirectMock.mockImplementation(() => {
      throw new Error("NEXT_REDIRECT");
    });

    await expect(Page()).rejects.toThrow("NEXT_REDIRECT");
    expect(redirectMock).toHaveBeenCalledWith("/login");
  });

  it("bloquea el viaje real si falta la oferta aceptada verificable", async () => {
    process.env.USE_MOCK = "false";
    simularCookie(tokenVigente());

    const verificarAceptacion = vi.spyOn(
      credencialM6Module,
      "verificarOfertaAceptadaM5",
    );
    const obtenerCredencial = vi.spyOn(
      credencialM6Module,
      "obtenerCredencialM6",
    );
    const buscarViaje = vi.spyOn(
      apiM6Module,
      "buscarViajePorSolicitud",
    );

    render(await Page());

    expect(screen.getByRole("alert")).toHaveTextContent(
      /falta la oferta aceptada verificable/i,
    );
    expect(verificarAceptacion).not.toHaveBeenCalled();
    expect(obtenerCredencial).not.toHaveBeenCalled();
    expect(buscarViaje).not.toHaveBeenCalled();
  });

  it("bloquea el viaje real si T002 no permite verificar la aceptación", async () => {
    process.env.USE_MOCK = "false";
    simularCookie(tokenVigente());

    const obtenerCredencial = vi.spyOn(
      credencialM6Module,
      "obtenerCredencialM6",
    );
    const buscarViaje = vi.spyOn(
      apiM6Module,
      "buscarViajePorSolicitud",
    );

    render(
      await Page({
        searchParams: Promise.resolve({ oferta: uid(101) }),
      }),
    );

    expect(screen.getByRole("alert")).toHaveTextContent(/T002/i);
    expect(screen.getByRole("alert")).toHaveTextContent(
      /verificación de la oferta aceptada/i,
    );
    expect(obtenerCredencial).not.toHaveBeenCalled();
    expect(buscarViaje).not.toHaveBeenCalled();
  });

  it("bloquea el viaje real si M5 no devuelve una aceptación verificable", async () => {
    process.env.USE_MOCK = "false";
    simularCookie(tokenVigente());

    const verificarAceptacion = vi
      .spyOn(credencialM6Module, "verificarOfertaAceptadaM5")
      .mockResolvedValue(null);
    const buscarViaje = vi.spyOn(
      apiM6Module,
      "buscarViajePorSolicitud",
    );

    render(
      await Page({
        searchParams: Promise.resolve({ oferta: uid(101) }),
      }),
    );

    expect(verificarAceptacion).toHaveBeenCalledWith(uid(101), uid(1));
    expect(screen.getByRole("alert")).toHaveTextContent(
      /no existe una oferta aceptada verificable/i,
    );
    expect(buscarViaje).not.toHaveBeenCalled();
  });

  it("bloquea la aceptación si no corresponde al conductor autenticado", async () => {
    process.env.USE_MOCK = "false";
    simularCookie(tokenVigente());

    mockAceptacionVerificada({ id_conductor: uid(2) });
    const buscarViaje = vi.spyOn(
      apiM6Module,
      "buscarViajePorSolicitud",
    );

    render(
      await Page({
        searchParams: Promise.resolve({ oferta: uid(101) }),
      }),
    );

    expect(screen.getByRole("alert")).toHaveTextContent(
      /no corresponde a la oferta solicitada y al conductor autenticado/i,
    );
    expect(buscarViaje).not.toHaveBeenCalled();
  });

  it("bloquea el viaje real si T001 no entrega una credencial M6 autorizada", async () => {
    process.env.USE_MOCK = "false";
    simularCookie(tokenVigente());

    mockAceptacionVerificada();
    const buscarViaje = vi.spyOn(
      apiM6Module,
      "buscarViajePorSolicitud",
    );

    render(
      await Page({
        searchParams: Promise.resolve({ oferta: uid(101) }),
      }),
    );

    expect(buscarViaje).not.toHaveBeenCalled();
    expect(screen.getByRole("alert")).toHaveTextContent(/T001/i);
    expect(screen.getByRole("alert")).toHaveTextContent(/credencial.*M6/i);
    expect(screen.queryByText(/Viaje #00009001/i)).not.toBeInTheDocument();
    expect(
      screen.queryByRole("heading", { name: /calificá al cliente/i }),
    ).not.toBeInTheDocument();
  });

  it("usa la solicitud_id exacta de la aceptación verificada y muestra solo el viaje correlacionado de M6", async () => {
    process.env.USE_MOCK = "false";
    simularCookie(tokenVigente());

    const verificarAceptacion = mockAceptacionVerificada();
    vi.spyOn(credencialM6Module, "obtenerCredencialM6").mockReturnValue({
      token: "jwt-m6-driver",
    });
    const buscarViaje = vi
      .spyOn(apiM6Module, "buscarViajePorSolicitud")
      .mockResolvedValue({
        datos: viajeM6(),
        etag: '"version-7"',
      });

    const pagina = await Page({
      searchParams: Promise.resolve({ oferta: uid(101) }),
    });
    render(pagina);

    expect(verificarAceptacion).toHaveBeenCalledWith(uid(101), uid(1));
    expect(buscarViaje).toHaveBeenCalledWith(uid(201), {
      token: "jwt-m6-driver",
    });
    expect(screen.getByText(/Viaje #00009001/i)).toBeInTheDocument();
    expect(screen.queryByText(/Viaje #00007777/i)).not.toBeInTheDocument();
    expect(screen.getByText(/Origen M6/i)).toBeInTheDocument();
    expect(screen.getByText(/Destino M6/i)).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("mantiene la correlación al recargar con la misma oferta en la URL", async () => {
    process.env.USE_MOCK = "false";
    simularCookie(tokenVigente());

    mockAceptacionVerificada();
    vi.spyOn(credencialM6Module, "obtenerCredencialM6").mockReturnValue({
      token: "jwt-m6-driver",
    });
    const buscarViaje = vi
      .spyOn(apiM6Module, "buscarViajePorSolicitud")
      .mockResolvedValue({
        datos: viajeM6(),
        etag: '"version-7"',
      });

    const searchParams = { oferta: uid(101) };
    const primera = await Page({
      searchParams: Promise.resolve(searchParams),
    });
    const segunda = await Page({
      searchParams: Promise.resolve(searchParams),
    });
    render(segunda);

    expect(buscarViaje).toHaveBeenNthCalledWith(1, uid(201), {
      token: "jwt-m6-driver",
    });
    expect(buscarViaje).toHaveBeenNthCalledWith(2, uid(201), {
      token: "jwt-m6-driver",
    });
    expect(primera).toBeDefined();
    expect(screen.getByText(/Viaje #00009001/i)).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("no abre otro viaje si M6 no devuelve una coincidencia exacta", async () => {
    process.env.USE_MOCK = "false";
    simularCookie(tokenVigente());

    mockAceptacionVerificada();
    vi.spyOn(credencialM6Module, "obtenerCredencialM6").mockReturnValue({
      token: "jwt-m6-driver",
    });
    vi.spyOn(apiM6Module, "buscarViajePorSolicitud").mockResolvedValue(null);

    render(
      await Page({
        searchParams: Promise.resolve({ oferta: uid(101) }),
      }),
    );

    expect(screen.getByRole("alert")).toHaveTextContent(
      /correlación autorizada y exacta/i,
    );
    expect(screen.queryByText(/Viaje #00007777/i)).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /finalizar viaje/i }),
    ).not.toBeInTheDocument();
  });

  it("falla cerrado si M6 devuelve más de un viaje para la misma solicitud", async () => {
    process.env.USE_MOCK = "false";
    simularCookie(tokenVigente());

    mockAceptacionVerificada();
    vi.spyOn(credencialM6Module, "obtenerCredencialM6").mockReturnValue({
      token: "jwt-m6-driver",
    });
    vi.spyOn(apiM6Module, "buscarViajePorSolicitud").mockRejectedValue(
      new apiM6Module.ErrorM6(
        409,
        "M6 devolvió más de un viaje para la misma solicitud.",
        { codigo: "CORRELACION_AMBIGUA" },
      ),
    );

    render(
      await Page({
        searchParams: Promise.resolve({ oferta: uid(101) }),
      }),
    );

    expect(screen.getByRole("alert")).toHaveTextContent(/más de un viaje/i);
    expect(screen.queryByRole("button", { name: /finalizar viaje/i })).not.toBeInTheDocument();
  });

  it("si M6 falla muestra el estado de error", async () => {
    process.env.USE_MOCK = "false";
    simularCookie(tokenVigente());

    mockAceptacionVerificada();
    vi.spyOn(credencialM6Module, "obtenerCredencialM6").mockReturnValue({
      token: "jwt-m6-driver",
    });
    vi.spyOn(apiM6Module, "buscarViajePorSolicitud").mockRejectedValue(
      new apiM6Module.ErrorM6(503, "Error de prueba al conectar con M6"),
    );

    const pagina = await Page({
      searchParams: Promise.resolve({ oferta: uid(101) }),
    });
    render(pagina);

    expect(screen.getByRole("alert")).toHaveTextContent(
      /Error de prueba al conectar con M6/i,
    );
  });
});
