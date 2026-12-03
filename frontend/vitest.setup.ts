import "@testing-library/jest-dom/vitest";
import { configure } from "@testing-library/react";

function conTimersFalsos(): boolean {
  return (
    Object.prototype.hasOwnProperty.call(setTimeout, "clock") ||
    (setTimeout as unknown as { _isMockFunction?: boolean })._isMockFunction === true
  );
}

// El asyncWrapper por defecto de Testing Library drena microtareas con
// setTimeout(0), que Vitest congela cuando la prueba usa vi.useFakeTimers().
// Con timers reales se conserva el drenaje original para no cambiar el orden
// en que otras pruebas observan las actualizaciones de React.
configure({
  asyncWrapper: async (cb) => {
    const resultado = await cb();
    if (conTimersFalsos()) {
      await Promise.resolve();
    } else {
      await new Promise<void>((resolve) => setTimeout(resolve, 0));
    }
    return resultado;
  },
});
