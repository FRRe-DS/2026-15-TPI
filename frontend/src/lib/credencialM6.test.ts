import { describe, expect, it, vi } from "vitest";

vi.mock("next/dist/compiled/server-only", () => ({}));

import { ErrorApi } from "./api";
import {
  obtenerCredencialM6,
  verificarOfertaAceptadaM5,
} from "./credencialM6";

describe("obtenerCredencialM6", () => {
  it("bloquea la integración real mientras T001 no autorice la credencial DRIVER", () => {
    try {
      obtenerCredencialM6();
      throw new Error("La credencial M6 no debería estar disponible.");
    } catch (error: unknown) {
      expect(error).toBeInstanceOf(ErrorApi);
      expect(error).toMatchObject({
        status: 501,
        codigo: "M6_NO_CONECTADO",
      });
      expect((error as Error).message).toMatch(/T001/);
    }
  });
});

describe("verificarOfertaAceptadaM5", () => {
  it("bloquea la correlación real mientras T002 no permita verificar la aceptación", async () => {
    await expect(
      verificarOfertaAceptadaM5(
        "00000000-0000-4000-8000-000000000101",
        "00000000-0000-4000-8000-000000000001",
      ),
    ).rejects.toMatchObject({
      status: 501,
      codigo: "ACEPTACION_NO_VERIFICABLE",
    });
  });
});
