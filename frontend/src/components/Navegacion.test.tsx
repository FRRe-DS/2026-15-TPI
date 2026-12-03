import { afterEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { Navegacion } from "./Navegacion";

const { usePathnameMock } = vi.hoisted(() => ({
  usePathnameMock: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  usePathname: usePathnameMock,
}));

describe("Navegacion", () => {
  afterEach(() => {
    vi.resetAllMocks();
  });

  it("enlaza a cada pantalla", () => {
    usePathnameMock.mockReturnValue("/");
    render(<Navegacion />);

    const pantallas = [
      { nombre: "Iniciar sesión", ruta: "/login" },
      { nombre: "Estado", ruta: "/estado" },
      { nombre: "Solicitudes", ruta: "/solicitudes" },
      { nombre: "Viaje", ruta: "/viaje" },
      { nombre: "Ubicación", ruta: "/ubicacion" },
    ];

    for (const pantalla of pantallas) {
      expect(
        screen.getByRole("link", { name: pantalla.nombre }),
      ).toHaveAttribute("href", pantalla.ruta);
    }
  });

  it("no muestra el enlace al listado público de conductores", () => {
    usePathnameMock.mockReturnValue("/");
    render(<Navegacion />);

    expect(
      screen.queryByRole("link", { name: "Conductores" }),
    ).not.toBeInTheDocument();
  });

  it.each(["/login", "/estado", "/solicitudes", "/viaje", "/ubicacion"])(
    "oculta el menú de secciones en el flujo del conductor (%s)",
    (ruta) => {
      usePathnameMock.mockReturnValue(ruta);

      const { container } = render(<Navegacion />);

      expect(container.firstChild).toBeNull();
    },
  );
});
