// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as apiM3 from "../../../lib/api";
import * as apiM5 from "../../../lib/api.m5";
import * as credencialM5 from "../../../lib/credencialM5";
import * as sesionVerificada from "../../../lib/sesion-verificada";
import type { Solicitud } from "../../../lib/tipos";
import { GET } from "./route";

vi.mock("../../../lib/sesion-verificada", () => ({ verificarSesion: vi.fn() }));

vi.mock("next/headers", () => ({
  cookies: async () => ({ get: () => ({ value: "token" }) }),
}));

const enUnRato = new Date(Date.now() + 60_000).toISOString();
const oferta = (oferta_id: string, vence_en = enUnRato) => ({ oferta_id, vence_en }) as Solicitud;

describe("GET /api/ofertas", () => {
  beforeEach(() => {
    vi.mocked(sesionVerificada.verificarSesion).mockResolvedValue({
      idConductor: "c1", token: "token", roles: ["CONDUCTOR"],
    });
    vi.spyOn(credencialM5, "obtenerCredencialM5").mockResolvedValue({} as never);
  });

  afterEach(() => vi.restoreAllMocks());

  it("devuelve solo las ofertas vigentes que M5 sigue considerando pendientes", async () => {
    vi.spyOn(apiM3, "listarSolicitudes").mockResolvedValue([
      oferta("vigente"), oferta("resuelta"), oferta("vencida", "2020-01-01T00:00:00Z"),
    ]);
    vi.spyOn(apiM5, "listarOfertasPendientesM5").mockResolvedValue([
      { oferta_id: "vigente" }, { oferta_id: "vencida" },
    ] as never);

    const respuesta = await GET();

    expect(await respuesta.json()).toEqual({ ofertas: [{ oferta_id: "vigente", vence_en: enUnRato }] });
  });

  it("sin sesión válida no consulta ofertas", async () => {
    vi.mocked(sesionVerificada.verificarSesion).mockResolvedValue(null);
    const listar = vi.spyOn(apiM3, "listarSolicitudes");

    expect((await GET()).status).toBe(401);
    expect(listar).not.toHaveBeenCalled();
  });
});
