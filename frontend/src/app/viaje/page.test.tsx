import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import Page from "./page";
import * as apiModule from "../../lib/api";
import { NOMBRE_COOKIE_SESION } from "../../lib/sesion";
import type { Solicitud } from "../../lib/tipos";
import { MOCK_UBICACION } from "../../mocks/conductor.mock";
import { uid } from "../../mocks/ids.mock";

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

describe("Página de Viaje (Server Component)", () => {
  const originalUseMock = process.env.USE_MOCK;

  beforeEach(() => {
    vi.restoreAllMocks();
    getCookieMock.mockReturnValue(undefined);
    cookiesMock.mockResolvedValue({ get: getCookieMock });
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

  it("bloquea el viaje real sin correlación autorizada con M6", async () => {
    process.env.USE_MOCK = "false";
    simularCookie(tokenVigente());

    const solicitudesMock: Solicitud[] = [
      {
        oferta_id: uid(101),
        solicitud_id: uid(201),
        id: uid(101),
        id_viaje: uid(7777),
        id_conductor: uid(1),
        tipo_vehiculo: "AUTO",
        origen_latitud: -34.6037,
        origen_longitud: -58.3816,
        destino_latitud: -34.6083,
        destino_longitud: -58.3712,
        estado: "ACEPTADO",
        vence_en: "2026-11-13T12:00:00Z",
        respuesta: "ACEPTADO",
        hora_rta: "2026-11-13T11:59:00Z",
      },
    ];

    vi.spyOn(apiModule, "listarSolicitudes").mockResolvedValue(solicitudesMock);
    const obtenerUbicacion = vi.spyOn(apiModule, "obtenerUbicacion");

    const pagina = await Page();
    render(pagina);

    expect(apiModule.listarSolicitudes).toHaveBeenCalledWith(uid(1), {
      token: expect.any(String),
      estado: "ACEPTADO",
    });
    expect(screen.getByRole("alert")).toHaveTextContent(/correlaci[oó]n.*M6/i);
    expect(screen.queryByText(/Viaje #00007777/i)).not.toBeInTheDocument();
    expect(obtenerUbicacion).not.toHaveBeenCalled();
    expect(
      screen.queryByRole("heading", { name: /calificá al cliente/i }),
    ).not.toBeInTheDocument();
  });

  it("si la API falla muestra el estado de error", async () => {
    process.env.USE_MOCK = "false";
    simularCookie(tokenVigente());

    vi.spyOn(apiModule, "listarSolicitudes").mockRejectedValue(
      new apiModule.ErrorApi(500, "Error de prueba al conectar con la API"),
    );

    const pagina = await Page();
    render(pagina);

    expect(screen.getByRole("alert")).toHaveTextContent(
      /Error de prueba al conectar con la API/i,
    );
  });

  it("no selecciona ningún viaje en M6 a partir de un ID de oferta arbitrario", async () => {
    process.env.USE_MOCK = "false";
    simularCookie(tokenVigente());

    const solicitudesMock: Solicitud[] = [
      {
        oferta_id: uid(101),
        solicitud_id: uid(201),
        id: uid(101),
        id_viaje: uid(7777),
        id_conductor: uid(1),
        tipo_vehiculo: "AUTO",
        origen_latitud: -34.6037,
        origen_longitud: -58.3816,
        destino_latitud: -34.6083,
        destino_longitud: -58.3712,
        estado: "ACEPTADO",
        vence_en: "2026-11-13T12:00:00Z",
        respuesta: "ACEPTADO",
        hora_rta: "2026-11-13T11:59:00Z",
      },
    ];

    vi.spyOn(apiModule, "listarSolicitudes").mockResolvedValue(solicitudesMock);
    render(await Page());

    expect(screen.getByRole("alert")).toHaveTextContent(/correlaci[oó]n.*M6/i);
    expect(screen.queryByRole("button", { name: /finalizar viaje/i })).not.toBeInTheDocument();
    expect(pushMock).not.toHaveBeenCalled();
  });
});
