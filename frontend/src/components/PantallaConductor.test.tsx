import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { PantallaConductor } from "./PantallaConductor";

describe("PantallaConductor", () => {
  it("presenta la pantalla sin reemplazar el flujo por pestañas de navegación", () => {
    render(
      <PantallaConductor
        titulo="Pedidos entrantes"
        descripcion="Solicitudes pendientes"
      >
        <p>Contenido</p>
      </PantallaConductor>,
    );

    expect(screen.getByRole("heading", { name: "Pedidos entrantes" })).toBeVisible();
    expect(screen.queryByText("Módulo M3")).not.toBeInTheDocument();
    expect(screen.queryByText("Conductor", { exact: true })).not.toBeInTheDocument();
    expect(
      screen.queryByRole("navigation", { name: "Pantallas del conductor" }),
    ).not.toBeInTheDocument();
  });
});
