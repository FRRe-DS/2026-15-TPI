import { afterEach, describe, expect, it, vi } from "vitest";
import { verificarOfertaAceptadaM5 } from "./aceptacionM5";
import { uid } from "../mocks/ids.mock";
import { obtenerCredencialM5 } from "./credencialM5";
import { consultarOfertaAceptadaM5 } from "./api.m5";

vi.mock("./credencialM5", () => ({
  obtenerCredencialM5: vi.fn(),
}));

vi.mock("./api.m5", () => ({
  consultarOfertaAceptadaM5: vi.fn(),
}));

afterEach(() => vi.resetAllMocks());

describe("verificarOfertaAceptadaM5", () => {
  const ofertaId = uid(101);
  const conductorId = uid(1);
  const solicitudId = uid(102);

  const credencial = {
    token: "token-servicio-m5",
    apiUrl: "http://m5.test/api/v1",
  };

  it("verifica la oferta aceptada utilizando la credencial de M5", async () => {
    vi.mocked(obtenerCredencialM5).mockResolvedValue(credencial);

    vi.mocked(consultarOfertaAceptadaM5).mockResolvedValue({
      oferta_id: ofertaId,
      solicitud_id: solicitudId,
      conductor_id: conductorId,
      estado: "aceptada",
    });

    await expect(
      verificarOfertaAceptadaM5(ofertaId, conductorId)
    ).resolves.toEqual({
      oferta_id: ofertaId,
      solicitud_id: solicitudId,
      id_conductor: conductorId,
    });

    expect(consultarOfertaAceptadaM5).toHaveBeenCalledWith(
      ofertaId,
      conductorId,
      credencial
    );
  });

  it("devuelve null cuando no existe una oferta aceptada", async () => {
    vi.mocked(obtenerCredencialM5).mockResolvedValue(credencial);
    vi.mocked(consultarOfertaAceptadaM5).mockResolvedValue(null);

    await expect(
      verificarOfertaAceptadaM5(ofertaId, conductorId)
    ).resolves.toBeNull();
  });

  it("no consulta M5 si falla la obtención de credenciales", async () => {
    vi.mocked(obtenerCredencialM5).mockRejectedValue(
      new Error("Credencial no disponible")
    );

    await expect(
      verificarOfertaAceptadaM5(ofertaId, conductorId)
    ).rejects.toThrow("Credencial no disponible");

    expect(consultarOfertaAceptadaM5).not.toHaveBeenCalled();
  });

  it("propaga los errores de consulta de M5", async () => {
    vi.mocked(obtenerCredencialM5).mockResolvedValue(credencial);

    vi.mocked(consultarOfertaAceptadaM5).mockRejectedValue(
      new Error("Acceso denegado")
    );

    await expect(
      verificarOfertaAceptadaM5(ofertaId, conductorId)
    ).rejects.toThrow("Acceso denegado");
  });
});
