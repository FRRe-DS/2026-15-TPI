import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { PanelConductor } from "./PanelConductor";

const { replaceMock, refreshMock } = vi.hoisted(() => ({
  replaceMock: vi.fn(),
  refreshMock: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  usePathname: () => "/estado",
  useRouter: () => ({ replace: replaceMock, refresh: refreshMock }),
}));

function montar(estado: "CONECTADO" | "DISPONIBLE" = "CONECTADO") {
  render(
    <PanelConductor nombre="Ana" apellido="Pérez" puntaje={4.6} estado={estado}>
      <p>contenido</p>
    </PanelConductor>,
  );
}

describe("PanelConductor", () => {
  beforeEach(() => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: true }));
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.resetAllMocks();
  });

  it("muestra el nombre del conductor y la sección activa", () => {
    montar();

    expect(screen.getByText("Ana Pérez")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Inicio" })).toHaveAttribute("aria-current", "page");
    expect(screen.getByRole("link", { name: "Pedidos" })).toHaveAttribute("href", "/solicitudes");
  });

  it("abre el menú y lo cierra con Escape", () => {
    montar();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Abrir menú" }));
    expect(screen.getByRole("dialog", { name: "Menú del conductor" })).toBeInTheDocument();

    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("cierra la sesión y vuelve al login", async () => {
    montar();
    fireEvent.click(screen.getByRole("button", { name: "Abrir menú" }));
    fireEvent.click(screen.getByRole("button", { name: "Cerrar sesión" }));

    await waitFor(() => expect(replaceMock).toHaveBeenCalledWith("/login"));
    expect(fetch).toHaveBeenCalledWith("/api/sesion", { method: "DELETE" });
  });

  it("avisa si no pudo cerrar la sesión", async () => {
    vi.mocked(fetch).mockResolvedValue({ ok: false } as Response);
    montar();
    fireEvent.click(screen.getByRole("button", { name: "Abrir menú" }));
    fireEvent.click(screen.getByRole("button", { name: "Cerrar sesión" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("No se pudo cerrar la sesión");
    expect(replaceMock).not.toHaveBeenCalled();
  });

  it("avisa desde otra pantalla cuando hay un pedido nuevo", async () => {
    vi.mocked(fetch).mockResolvedValue({
      ok: true,
      json: async () => ({ ofertas: [{ oferta_id: "o1", vence_en: "2999-01-01T00:00:00Z" }] }),
    } as Response);
    montar("DISPONIBLE");

    expect(await screen.findByText("¡Tenés un pedido nuevo!")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Ver" })).toHaveAttribute("href", "/solicitudes");
  });

  it("advierte que cerrar sesión no desconecta a un conductor disponible", () => {
    montar("DISPONIBLE");
    fireEvent.click(screen.getByRole("button", { name: "Abrir menú" }));

    expect(screen.getByText(/Seguís disponible aunque cierres sesión/)).toBeInTheDocument();
  });
});
