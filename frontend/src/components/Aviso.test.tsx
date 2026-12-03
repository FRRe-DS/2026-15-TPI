import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { Aviso, DURACION_AVISO_MS } from "./Aviso";

describe("Aviso", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("desaparece solo a los 5 segundos", () => {
    render(<Aviso mensaje="Listo" />);
    expect(screen.getByRole("status")).toHaveTextContent("Listo");

    act(() => vi.advanceTimersByTime(DURACION_AVISO_MS));

    expect(screen.queryByRole("status")).not.toBeInTheDocument();
  });

  it("se puede cerrar antes", () => {
    render(<Aviso mensaje="Listo" />);

    fireEvent.click(screen.getByRole("button", { name: "Cerrar aviso" }));

    expect(screen.queryByRole("status")).not.toBeInTheDocument();
  });
});
