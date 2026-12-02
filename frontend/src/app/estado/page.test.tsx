import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import Page from "./page";
import * as apiModule from "../../lib/api";
import { NOMBRE_COOKIE_SESION } from "../../lib/sesion";
import { MOCK_ESTADOS_CONDUCTOR } from "../../mocks/conductor.mock";
import { MOCK_CONDUCTORES } from "../../mocks/conductores.mock";
import { uid } from "../../mocks/ids.mock";

const { cookiesMock, getCookieMock, redirectMock, pushMock } = vi.hoisted(
  () => ({
    cookiesMock: vi.fn(),
    getCookieMock: vi.fn(),
    redirectMock: vi.fn(),
    pushMock: vi.fn(),
  })
);

vi.mock("next/headers", () => ({
  cookies: cookiesMock,
}));

vi.mock("next/navigation", () => ({
  redirect: redirectMock,
  useRouter: () => ({ push: pushMock, replace: vi.fn() }),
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
  crearToken({
    id_conductor: uid(1),
    exp: Math.floor(Date.now() / 1000) + 300,
  });

function simularCookie(token: string | null) {
  getCookieMock.mockImplementation((nombre: string) =>
    token !== null && nombre === NOMBRE_COOKIE_SESION
      ? { name: nombre, value: token }
      : undefined
  );
  cookiesMock.mockResolvedValue({ get: getCookieMock });
  verificarSesionMock.mockImplementation(verificarSesionDePrueba);
}

describe("Página de Estado (Server Component)", () => {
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

  it("no permite volver a DISPONIBLE desde OCUPADO sin un cierre confirmado", async () => {
    process.env.USE_MOCK = "false";
    simularCookie(tokenVigente());
    vi.spyOn(apiModule, "obtenerEstado").mockResolvedValue(
      MOCK_ESTADOS_CONDUCTOR.OCUPADO
    );
    vi.spyOn(apiModule, "obtenerConductor").mockResolvedValue(
      MOCK_CONDUCTORES[0]
    );
    const actualizarEstado = vi
      .spyOn(apiModule, "actualizarEstado")
      .mockResolvedValue(MOCK_ESTADOS_CONDUCTOR.DISPONIBLE);

    const user = userEvent.setup();
    render(await Page());

    await user.click(screen.getByRole("button", { name: "DISPONIBLE" }));

    const alerta = await screen.findByRole("alert");
    expect(alerta).toHaveTextContent(/TRANSICION_INVALIDA|M6/i);
    expect(actualizarEstado).not.toHaveBeenCalled();
    expect(pushMock).not.toHaveBeenCalled();
    expect(screen.getByTestId("estado-actual")).toHaveTextContent("OCUPADO");
  });

  it("no muestra el mensaje crudo de M3 al cargar el estado (#163.10)", async () => {
    process.env.USE_MOCK = "false";
    simularCookie(tokenVigente());
    vi.spyOn(apiModule, "obtenerEstado").mockRejectedValue(
      new apiModule.ErrorApi(500, "Detalle interno de la base"),
    );
    vi.spyOn(apiModule, "obtenerConductor").mockResolvedValue(
      MOCK_CONDUCTORES[0],
    );

    render(await Page());

    const alerta = await screen.findByRole("alert");
    expect(alerta).not.toHaveTextContent(/Detalle interno de la base/i);
    expect(alerta).toHaveTextContent(/M3 no disponible/i);
  });
});
