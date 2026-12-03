import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";
import path from "node:path";

export default defineConfig({
  plugins: [react()],
  test: {
    environment: "jsdom",
    globals: true,
    setupFiles: ["./vitest.setup.ts"],
    coverage: {
      provider: "v8",
      reporter: ["text", "html", "lcov", "json-summary"],
      reportsDirectory: "./reports/coverage",
      include: ["src/**/*.{ts,tsx}"],
      exclude: ["src/**/*.test.{ts,tsx}", "src/mocks/**", "vitest.setup.ts"],
    },
  },
  resolve: {
    alias: {
      "server-only": path.resolve(__dirname, "vitest.server-only.ts"),
      "@": path.resolve(__dirname, "src"),
    },
  },
});