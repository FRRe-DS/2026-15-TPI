import { describe, expect, it, vi } from "vitest";

vi.mock("next/dist/compiled/server-only", () => ({}));

import { ErrorApi } from "./api";
import { obtenerCredencialM5 } from "./credencialM5";

describe("obtenerCredencialM5", () => {
  it("bloquea la integración real mientras T002 no autorice una credencial", () => {
    try {
      obtenerCredencialM5();
      throw new Error("La credencial M5 no debería estar disponible.");
    } catch (error: unknown) {
      expect(error).toBeInstanceOf(ErrorApi);
      expect(error).toMatchObject({
        status: 501,
        codigo: "M5_NO_CONECTADO",
      });
      expect((error as Error).message).toMatch(/T002/);
    }
  });
});
