import { describe, it, expect, vi } from "vitest";

const { redirectMock } = vi.hoisted(() => ({ redirectMock: vi.fn() }));

vi.mock("next/navigation", () => ({ redirect: redirectMock }));

import Page from "./page";

describe("Page raíz", () => {
  it("redirige al login del conductor", () => {
    Page();

    expect(redirectMock).toHaveBeenCalledWith("/login");
  });
});
