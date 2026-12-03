import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import Page from "./page";
import * as apiModule from "../../lib/api";
import { NOMBRE_COOKIE_SESION } from "../../lib/sesion";
import { MOCK_UBICACION } from "../../mocks/conductor.mock";
import { uid } from "../../mocks/ids.mock";

const { cookiesMock, getCookieMock, redirectMock } = vi.hoisted(() => ({
  cookiesMock: vi.fn(),
  getCookieMock: vi.fn(),
  redirectMock: vi.fn(),
}));

vi.mock("next/headers", () => ({
  cookies: cookiesMock,
}));

vi.mock("next/navigation", () => ({
  redirect: redirectMock,
}));

const { verificarSesionMock } = vi.hoisted(() => ({
  verificarSesionMock: vi.fn(),
}));

vi.mock("../../lib/sesion-verificada", () => ({
  verificarSesion: verificarSesionMock,
}));

function verificarSesionDePrueba(token: string | null | undefined) {
  if (!token) return null;
  try {
    const payload = JSON.parse(Buffer.from(token.split(".")[1], "base64url").toString("utf8"));
    if (typeof payload.exp !== "number" || payload.exp * 1000 <= Date.now()) return null;
    if (typeof payload.id_conductor !== "string") return null;
    return { idConductor: payload.id_conductor, token, roles: ["CONDUCTOR"] };
  } catch {
    return null;
  }
}

function crearToken(payload: Record<string, unknown>): string {
  const parte = (objeto: unknown) =>
    Buffer.from(JSON.stringify(objeto)).toString("base64url");
  return `${parte({ alg: "none", typ: "JWT" })}.${parte(payload)}.firma`;
}

const tokenVigente = () =>
  crearToken({ id_conductor: uid(1), exp: Math.floor(Date.now() / 1000) + 300 });

function simularCookie(token: string | null) {
  getCookieMock.mockImplementation((nombre: string) =>
    token !== null && nombre === NOMBRE_COOKIE_SESION
      ? { name: nombre, value: token }
      : undefined,
  );
  cookiesMock.mockResolvedValue({ get: getCookieMock });
  verificarSesionMock.mockImplementation(verificarSesionDePrueba);
}

describe("Página de Ubicación (Server Component)", () => {
  const originalUseMock = process.env.USE_MOCK;

  beforeEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
    if (originalUseMock === undefined) {
      delete process.env.USE_MOCK;
    } else {
      process.env.USE_MOCK = originalUseMock;
    }
    vi.resetAllMocks();
  });

  it("en modo mock muestra la ubicación simulada sin llamar a la API", async () => {
    process.env.USE_MOCK = "true";
    const obtenerUbicacion = vi.spyOn(apiModule, "obtenerUbicacion");

    const pagina = await Page();
    render(pagina);

    expect(obtenerUbicacion).not.toHaveBeenCalled();
    expect(screen.getByText(String(MOCK_UBICACION.latitud))).toBeInTheDocument();
    expect(screen.getByText(String(MOCK_UBICACION.longitud))).toBeInTheDocument();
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

  it("con sesión obtiene la ubicación del conductor y la muestra", async () => {
    process.env.USE_MOCK = "false";
    simularCookie(tokenVigente());
    vi.spyOn(apiModule, "obtenerUbicacion").mockResolvedValue(MOCK_UBICACION);

    const pagina = await Page();
    render(pagina);

    expect(apiModule.obtenerUbicacion).toHaveBeenCalledWith(uid(1), {
      token: expect.any(String),
    });
    expect(screen.getByText(String(MOCK_UBICACION.latitud))).toBeInTheDocument();
    expect(screen.getByText(String(MOCK_UBICACION.longitud))).toBeInTheDocument();
  });

  it("si la API falla muestra el error", async () => {
    process.env.USE_MOCK = "false";
    simularCookie(tokenVigente());
    vi.spyOn(apiModule, "obtenerUbicacion").mockRejectedValue(
      new apiModule.ErrorApi(500, "Error de prueba al obtener la ubicación"),
    );

    const pagina = await Page();
    render(pagina);

    // #163.10: no se muestra el mensaje crudo de M3.
    expect(screen.getByRole("alert")).toHaveTextContent(
      /M3 no disponible/i,
    );
    expect(screen.queryByText(/error de prueba al obtener la ubicación/i)).not.toBeInTheDocument();
    expect(screen.queryByText("Ubicación desconocida")).not.toBeInTheDocument();
  });
});
