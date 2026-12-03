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

  async function cargarAccion() {
    process.env.USE_MOCK = "false";
    const token = tokenVigente();
    simularCookie(token);
    vi.spyOn(apiModule, "obtenerEstado").mockResolvedValue(MOCK_ESTADOS_CONDUCTOR.CONECTADO);
    vi.spyOn(apiModule, "obtenerConductor").mockResolvedValue(MOCK_CONDUCTORES[0]);
    const pagina = await Page();
    return { cambiar: pagina.props.children[1].props.cambiarEstado, token };
  }

  it("devuelve el estado confirmado usando la identidad de la sesión", async () => {
    const { cambiar, token } = await cargarAccion();
    const actualizar = vi.spyOn(apiModule, "actualizarEstado").mockResolvedValue(MOCK_ESTADOS_CONDUCTOR.DISPONIBLE);
    await expect(cambiar("DISPONIBLE")).resolves.toEqual({ ok: true, estado: MOCK_ESTADOS_CONDUCTOR.DISPONIBLE });
    expect(actualizar).toHaveBeenCalledExactlyOnceWith(uid(1), { estado: "DISPONIBLE" }, { token });
  });

  it("devuelve el mismo formato en demo sin consultar M3", async () => {
    process.env.USE_MOCK = "true";
    const consultar = vi.spyOn(apiModule, "obtenerEstado");
    const actualizar = vi.spyOn(apiModule, "actualizarEstado");
    const pagina = await Page();
    const cambiar = pagina.props.children[1].props.cambiarEstado;

    try {
      await expect(cambiar("DISPONIBLE")).resolves.toMatchObject({
        ok: true, estado: { estado: "DISPONIBLE" },
      });
      expect(consultar).not.toHaveBeenCalled();
      expect(actualizar).not.toHaveBeenCalled();
    } finally {
      await cambiar("CONECTADO");
    }
  });

  it.each([
    [429, "TOO_MANY_REQUESTS"],
    [503, "SERVICE_UNAVAILABLE"],
    [0, "TIEMPO_AGOTADO"],
    [403, "NO_AUTORIZADO"],
  ])("serializa y sanitiza un error M3 %i", async (status, codigo) => {
    const { cambiar } = await cargarAccion();
    const reintentarEnSegundos = status === 429 || status === 503 ? 60 : undefined;
    vi.spyOn(apiModule, "actualizarEstado").mockRejectedValue(
      new apiModule.ErrorApi(status, "Detalle interno: token privado", codigo, reintentarEnSegundos),
    );

    const resultado = await cambiar("CONECTADO");
    expect(JSON.parse(JSON.stringify(resultado))).toEqual(resultado);
    expect(resultado).toMatchObject({
      ok: false, error: { modulo: "M3", status: status || null, codigo, reintentarEnSegundos: reintentarEnSegundos ?? null },
    });
    expect(resultado.error.mensaje).not.toMatch(/detalle interno|token privado/i);
  });

  it("serializa un fallo al comprobar el estado previo sin enviar el PATCH", async () => {
    const { cambiar } = await cargarAccion();
    vi.mocked(apiModule.obtenerEstado).mockRejectedValue(new Error("URL privada"));
    const actualizar = vi.spyOn(apiModule, "actualizarEstado");
    await expect(cambiar("DISPONIBLE")).resolves.toMatchObject({
      ok: false, error: { modulo: "M3", status: null, codigo: null, mensaje: expect.stringMatching(/M3 no disponible/i) },
    });
    expect(actualizar).not.toHaveBeenCalled();
  });

  it("muestra mensajes seguros para el estado y el perfil", async () => {
    await cargarAccion();
    vi.mocked(apiModule.obtenerEstado).mockRejectedValue(new apiModule.ErrorApi(503, "URL privada"));
    vi.mocked(apiModule.obtenerConductor).mockRejectedValue(new apiModule.ErrorApi(403, "Token secreto"));
    render(await Page());
    expect(screen.getByRole("alert")).toHaveTextContent(/M3 no disponible/i);
    expect(screen.queryByText(/URL privada|token secreto/i)).not.toBeInTheDocument();

    vi.mocked(apiModule.obtenerEstado).mockResolvedValue(MOCK_ESTADOS_CONDUCTOR.CONECTADO);
    const vista = render(await Page());
    expect(vista.getByText(/no se pudo cargar el puntaje.*no tenés autorización/i)).toBeInTheDocument();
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
