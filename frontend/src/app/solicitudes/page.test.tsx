import { afterEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import Page from "./page";

const { pushMock } = vi.hoisted(() => ({
  pushMock: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: pushMock }),
}));

describe("Página de solicitudes", () => {
  const originalUseMock = process.env.USE_MOCK;

  afterEach(() => {
    if (originalUseMock === undefined) {
      delete process.env.USE_MOCK;
    } else {
      process.env.USE_MOCK = originalUseMock;
    }
    vi.resetAllMocks();
  });

  it("en modo demo muestra solo las ofertas que se pueden aceptar", async () => {
    process.env.USE_MOCK = "true";

    render(await Page());

    expect(screen.getAllByRole("listitem")).toHaveLength(1);
    expect(
      screen.getByRole("listitem", { name: /solicitud 00000341/i }),
    ).toBeInTheDocument();
    expect(screen.getByText("PENDIENTE")).toBeInTheDocument();
    expect(screen.queryByText("ACEPTADO")).not.toBeInTheDocument();
    expect(screen.queryByText("RECHAZADO")).not.toBeInTheDocument();
    expect(screen.queryByText("VENCIDA")).not.toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "cambiá tu estado" }),
    ).toHaveAttribute("href", "/estado");
  });
});
