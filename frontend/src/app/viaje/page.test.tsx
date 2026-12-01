import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import Page from "./page";
import * as apiModule from "../../lib/api";
import { NOMBRE_COOKIE_SESION } from "../../lib/sesion";
import type { Solicitud } from "../../lib/tipos";
import {
  MOCK_ESTADOS_CONDUCTOR,
  MOCK_UBICACION,
} from "../../mocks/conductor.mock";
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
    expect(screen.getByText("OCUPADO")).toBeInTheDocument();
    expect(screen.getByText(/Laura Gómez/i)).toBeInTheDocument();
    expect(screen.getByText("Ubicación actual")).toBeInTheDocument();
    expect(screen.getByText(String(MOCK_UBICACION.latitud))).toBeInTheDocument();
    expect(screen.getByText(String(MOCK_UBICACION.longitud))).toBeInTheDocument();
  });

  it("abre el viaje asociado a la oferta aceptada desde las solicitudes", async () => {
    process.env.USE_MOCK = "true";

    const pagina = await Page({
      searchParams: Promise.resolve({ oferta: uid(341) }),
    });
    render(pagina);

    expect(screen.getByText(/Viaje #00005522/i)).toBeInTheDocument();
    expect(screen.getByText("Ubicación actual")).toBeInTheDocument();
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

  it("con sesión en modo real obtiene las solicitudes y renderiza el viaje", async () => {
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
    vi.spyOn(apiModule, "obtenerUbicacion").mockResolvedValue(MOCK_UBICACION);

    const pagina = await Page();
    render(pagina);

    expect(apiModule.listarSolicitudes).toHaveBeenCalledWith(uid(1), {
      token: expect.any(String),
      estado: "ACEPTADO",
    });
    expect(screen.getByText(/Viaje #00007777/i)).toBeInTheDocument();
    expect(screen.getByText("OCUPADO")).toBeInTheDocument();
    expect(screen.getByText("Ubicación actual")).toBeInTheDocument();
    expect(apiModule.obtenerUbicacion).toHaveBeenCalledWith(uid(1), {
      token: expect.any(String),
    });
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

  it("no vuelve a DISPONIBLE si M6 todavía no confirmó el cierre del viaje", async () => {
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
    vi.spyOn(apiModule, "obtenerUbicacion").mockResolvedValue(MOCK_UBICACION);
    const actualizarEstado = vi
      .spyOn(apiModule, "actualizarEstado")
      .mockResolvedValue(MOCK_ESTADOS_CONDUCTOR.DISPONIBLE);

    const user = userEvent.setup();
    render(await Page());

    await user.click(screen.getByRole("button", { name: /pasajero subió/i }));
    await user.click(
      screen.getByRole("button", { name: /finalizar viaje/i })
    );

    const alerta = await screen.findByRole("alert");
    expect(alerta).toHaveTextContent(/M6|confirm/i);
    expect(actualizarEstado).not.toHaveBeenCalled();
    expect(pushMock).not.toHaveBeenCalled();
  });
});
