import { render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { RefrescoAutomatico } from "./RefrescoAutomatico";

const { refresh } = vi.hoisted(() => ({ refresh: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));

describe("RefrescoAutomatico", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    refresh.mockClear();
  });
  afterEach(() => vi.useRealTimers());

  it("refresca la pantalla cada intervalo y se detiene al desmontar", () => {
    const vista = render(<RefrescoAutomatico segundos={3} />);

    vi.advanceTimersByTime(6000);
    expect(refresh).toHaveBeenCalledTimes(2);

    vista.unmount();
    vi.advanceTimersByTime(6000);
    expect(refresh).toHaveBeenCalledTimes(2);
  });
});
