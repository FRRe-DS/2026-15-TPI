import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  guardarEstadoDemo,
  leerEstadoDemo,
  NOMBRE_COOKIE_ESTADO_DEMO,
} from "./estado-demo";
import { uid } from "../mocks/ids.mock";

const { cookiesMock, getMock, setMock, almacen } = vi.hoisted(() => ({
  cookiesMock: vi.fn(),
  getMock: vi.fn(),
  setMock: vi.fn(),
  almacen: { valor: undefined as string | undefined },
}));

vi.mock("next/headers", () => ({
  cookies: cookiesMock,
}));

describe("estado demo del conductor", () => {
  beforeEach(() => {
    almacen.valor = undefined;
    getMock.mockImplementation((nombre: string) =>
      nombre === NOMBRE_COOKIE_ESTADO_DEMO && almacen.valor
        ? { value: almacen.valor }
        : undefined,
    );
    setMock.mockImplementation((_nombre: string, valor: string) => {
      almacen.valor = valor;
    });
    cookiesMock.mockResolvedValue({ get: getMock, set: setMock });
  });

  afterEach(() => {
    vi.resetAllMocks();
  });

  it("empieza conectado y sin ofertas respondidas", async () => {
    await expect(leerEstadoDemo()).resolves.toMatchObject({
      estado: "CONECTADO",
      respuestas: {},
      ofertaActiva: null,
      persistido: false,
    });
  });

  it("persiste estado, respuesta y oferta activa en una cookie httpOnly", async () => {
    await guardarEstadoDemo({
      estado: "OCUPADO",
      respuestas: { [uid(341)]: "ACEPTADO" },
      ofertaActiva: uid(341),
      etapaViaje: "aceptado",
    });

    expect(setMock).toHaveBeenCalledWith(
      NOMBRE_COOKIE_ESTADO_DEMO,
      expect.any(String),
      expect.objectContaining({ httpOnly: true, sameSite: "lax" }),
    );
    await expect(leerEstadoDemo()).resolves.toMatchObject({
      estado: "OCUPADO",
      respuestas: { [uid(341)]: "ACEPTADO" },
      ofertaActiva: uid(341),
      etapaViaje: "aceptado",
      persistido: true,
    });
  });

  it("recupera un estado inicial seguro si la cookie está corrupta", async () => {
    almacen.valor = "no-es-un-estado";

    await expect(leerEstadoDemo()).resolves.toMatchObject({
      estado: "CONECTADO",
      respuestas: {},
      ofertaActiva: null,
      persistido: false,
    });
  });
});
