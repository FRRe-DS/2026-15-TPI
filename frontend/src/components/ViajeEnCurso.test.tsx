import { describe, it, expect, vi, afterEach } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ViajeEnCurso, type ViajeDetalle, type ViajeEnCursoProps } from "./ViajeEnCurso";
import type { ErrorIntegracion } from "../lib/errorIntegracion";
import { uid } from "../mocks/ids.mock";
import { MOCK_UBICACION } from "../mocks/conductor.mock";
import { ErrorApi } from "../lib/api";
import { mensajeSinModulos, normalizarError } from "../lib/errorIntegracion";

const { pushMock } = vi.hoisted(() => ({
  pushMock: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    push: pushMock,
    replace: vi.fn(),
    refresh: vi.fn(),
  }),
}));

const viajeEjemplo: ViajeDetalle = {
  id: uid(340),
  id_viaje: uid(5521),
  id_cliente: uid(501),
  id_conductor: uid(1),
  estado: "ACEPTADO",
  pasajero: "Laura Gómez",
  origen: "Av. San Martín 1540",
  destino: "Maipú 850",
  tarifa: "4.250",
};

afterEach(() => {
  vi.clearAllMocks();
});

describe("ViajeEnCurso (T727)", () => {
  it.each([
    [409, "UBICACION_NO_DISPONIBLE", false],
    [409, "MOTIVO_INVALIDO", false],
    [409, "REQUEST_IN_PROGRESS", true],
    [409, "CONFLICT", true],
    [412, "PRECONDITION_FAILED", true],
    [422, "IDEMPOTENCY_KEY_REUSED", true],
    [0, "TIEMPO_AGOTADO", true],
  ])("reconciliación para el error %i %s", async (status, codigo, requiereConsulta) => {
    const user = userEvent.setup();
    const error = normalizarError(new ErrorApi(status, "Detalle interno", codigo), "M6");
    const registrarLlegada = vi.fn().mockResolvedValue({ ok: false, error, mensaje: error.mensaje });
    const consultarEstadoReal = vi.fn().mockResolvedValue({ ok: true, estado: "PENDING_ARRIVAL" });
    render(
      <ViajeEnCurso viaje={{ ...viajeEjemplo, estado_m6: "PENDING_ARRIVAL" }} modoSimulado={false}
        registrarLlegada={registrarLlegada} consultarEstadoReal={consultarEstadoReal} />,
    );

    const llegada = screen.getByRole("button", { name: /registrar llegada/i });
    await user.click(llegada);
    expect(await screen.findByRole("alert")).toHaveTextContent(mensajeSinModulos(error.mensaje));

    if (requiereConsulta) {
      expect(llegada).toBeDisabled();
      await user.click(screen.getByRole("button", { name: /actualizar estado/i }));
      expect(consultarEstadoReal).toHaveBeenCalledOnce();
      expect(llegada).toBeEnabled();
    } else {
      expect(llegada).toBeEnabled();
      expect(consultarEstadoReal).not.toHaveBeenCalled();
    }
  });

  it("muestra el viaje tras la aceptación con identificador, datos y estado inicial del viaje", () => {
    render(<ViajeEnCurso viaje={viajeEjemplo} modoSimulado etapaInicial="en_curso" />);

    expect(screen.getByText(/Viaje #00005521/i)).toBeInTheDocument();
    expect(screen.getByText(/estado del viaje: viaje en curso/i)).toBeInTheDocument();
    expect(screen.getByText(/Laura Gómez/i)).toBeInTheDocument();
    expect(screen.getByText(/Av\. San Martín 1540/i)).toBeInTheDocument();
    expect(screen.getByText(/Maipú 850/i)).toBeInTheDocument();
    expect(screen.getByText(/\$ 4\.250/i)).toBeInTheDocument();

    // Stepper inicial: paso 1 completado, paso 2 activo, paso 3 pendiente
    const paso1 = screen.getByRole("listitem", { name: /conductor en camino/i });
    const paso2 = screen.getByRole("listitem", { name: /pasajero a bordo/i });
    const paso3 = screen.getByRole("listitem", { name: /destino final/i });

    expect(paso1).toBeInTheDocument();
    expect(paso2).toHaveAttribute("aria-current", "step");
    expect(paso3).not.toHaveAttribute("aria-current");

    // Botones iniciales
    expect(screen.getByRole("button", { name: /pasajero subió/i })).toBeEnabled();
    expect(screen.getByRole("button", { name: /finalizar viaje/i })).toBeDisabled();
  });

  it("muestra la ubicación actual dentro del viaje", () => {
    render(
      <ViajeEnCurso viaje={viajeEjemplo} modoSimulado ubicacion={MOCK_UBICACION} />,
    );

    expect(screen.getByText("Ubicación actual")).toBeInTheDocument();
    expect(
      screen.getByText(String(MOCK_UBICACION.latitud)),
    ).toBeInTheDocument();
    expect(
      screen.getByText(String(MOCK_UBICACION.longitud)),
    ).toBeInTheDocument();
  });

  it("«Pasajero subió» cambia el paso mostrado y habilita «Finalizar viaje»", async () => {
    const user = userEvent.setup();
    render(<ViajeEnCurso viaje={viajeEjemplo} modoSimulado etapaInicial="en_curso" />);

    const botonSubio = screen.getByRole("button", { name: /pasajero subió/i });
    const botonFinalizar = screen.getByRole("button", { name: /finalizar viaje/i });

    expect(botonSubio).toBeEnabled();
    expect(botonFinalizar).toBeDisabled();

    const paso2 = screen.getByRole("listitem", { name: /pasajero a bordo/i });
    expect(paso2).toHaveAttribute("aria-current", "step");

    await user.click(botonSubio);

    // El paso avanza al paso 3 (viaje hacia el destino)
    const paso3 = screen.getByRole("listitem", { name: /destino final/i });
    expect(paso3).toHaveAttribute("aria-current", "step");
    expect(paso2).not.toHaveAttribute("aria-current");

    // Botón pasajero subió deshabilitado y finalizar viaje habilitado
    expect(botonSubio).toBeDisabled();
    expect(botonFinalizar).toBeEnabled();
  });

  it("nunca utiliza el texto «quedar disponible» en los botones", () => {
    render(<ViajeEnCurso viaje={viajeEjemplo} modoSimulado etapaInicial="en_curso" />);

    expect(screen.queryByText(/quedar disponible/i)).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /quedar disponible/i })
    ).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: /finalizar viaje/i })).toBeInTheDocument();
  });

  it("si falla la finalización del viaje muestra alerta y no redirige", async () => {
    const user = userEvent.setup();
    const finalizarViajeMock = vi.fn().mockRejectedValue(
      new Error("Error al conectar con la API central")
    );

    render(
      <ViajeEnCurso
        viaje={viajeEjemplo}
        modoSimulado
        etapaInicial="en_curso"
        finalizarViaje={finalizarViajeMock}
      />
    );

    await user.click(screen.getByRole("button", { name: /pasajero subió/i }));
    await user.click(screen.getByRole("button", { name: /finalizar viaje/i }));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      /Error al conectar con la API central/i
    );
    expect(pushMock).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: /finalizar viaje/i })).toBeEnabled();
  });

  it("muestra el estado de carga", () => {
    render(<ViajeEnCurso modoSimulado cargando />);

    expect(screen.getByRole("status")).toHaveTextContent(/cargando viaje en curso/i);
  });

  it("muestra el estado de error", () => {
    render(<ViajeEnCurso modoSimulado error="No se pudo cargar el viaje en curso" />);

    expect(screen.getByRole("alert")).toHaveTextContent(
      /No se pudo cargar el viaje en curso/i
    );
  });

  it("muestra el estado vacío «Sin viaje en curso» cuando no hay viaje", () => {
    render(<ViajeEnCurso modoSimulado viaje={null} />);

    expect(screen.getByText(/Sin viaje en curso/i)).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /finalizar viaje/i })
    ).not.toBeInTheDocument();
  });
});

describe("ViajeEnCurso — flujo simulado de viaje (T016)", () => {
  it("registra la llegada y avanza el estado", async () => {
    const user = userEvent.setup();
    render(<ViajeEnCurso viaje={viajeEjemplo} modoSimulado />);

    expect(screen.getByRole("status")).toHaveTextContent("Oferta aceptada");
    await user.click(screen.getByRole("button", { name: /registrar llegada/i }));

    expect(screen.getByRole("status")).toHaveTextContent("Llegada registrada");
    expect(screen.getByRole("button", { name: /iniciar viaje/i })).toBeEnabled();
  });

  it("solo permite iniciar después de registrar llegada", async () => {
    const user = userEvent.setup();
    render(<ViajeEnCurso viaje={viajeEjemplo} modoSimulado />);

    expect(screen.queryByRole("button", { name: /iniciar viaje/i })).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /registrar llegada/i }));
    await user.click(screen.getByRole("button", { name: /iniciar viaje/i }));

    expect(screen.getByRole("status")).toHaveTextContent("Viaje en curso");
    expect(screen.getByRole("button", { name: /pasajero subió/i })).toBeEnabled();
  });

  it("no permite finalizar mientras el pasajero no haya subido", async () => {
    const user = userEvent.setup();
    render(<ViajeEnCurso viaje={viajeEjemplo} modoSimulado />);

    await user.click(screen.getByRole("button", { name: /registrar llegada/i }));
    await user.click(screen.getByRole("button", { name: /iniciar viaje/i }));

    expect(screen.getByRole("button", { name: /finalizar viaje/i })).toBeDisabled();
  });

  it("completa el viaje, pide DISPONIBLE y ofrece calificar sin salir de la pantalla", async () => {
    const user = userEvent.setup();
    let resolverFinalizacion: (() => void) | undefined;
    const finalizarViaje = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          resolverFinalizacion = resolve;
        }),
    );
    const calificarCliente = vi.fn().mockResolvedValue(undefined);
    render(
      <ViajeEnCurso
        viaje={viajeEjemplo}
        modoSimulado
        finalizarViaje={finalizarViaje}
        calificarCliente={calificarCliente}
      />,
    );

    await user.click(screen.getByRole("button", { name: /registrar llegada/i }));
    await user.click(screen.getByRole("button", { name: /iniciar viaje/i }));
    await user.click(screen.getByRole("button", { name: /pasajero subió/i }));
    await user.click(screen.getByRole("button", { name: /finalizar viaje/i }));

    expect(screen.getByRole("button", { name: /finalizar viaje/i })).toHaveAttribute(
      "aria-busy",
      "true",
    );
    expect(screen.getByRole("button", { name: /finalizar viaje/i })).toBeDisabled();
    resolverFinalizacion?.();

    await waitFor(() => {
      expect(screen.getByRole("status")).toHaveTextContent("Viaje completado");
    });
    expect(finalizarViaje).toHaveBeenCalledWith({ estado: "DISPONIBLE" });
    expect(screen.queryByRole("button", { name: /cancelar viaje/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /finalizar viaje/i })).not.toBeInTheDocument();
    expect(screen.getByRole("heading", { name: /calificá al cliente/i })).toBeInTheDocument();
    expect(pushMock).not.toHaveBeenCalled();
  });

  it("envía la calificación del viaje completado y vuelve a solicitudes", async () => {
    const user = userEvent.setup();
    let resolverCalificacion: (() => void) | undefined;
    const calificarCliente = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          resolverCalificacion = resolve;
        }),
    );
    render(
      <ViajeEnCurso
        viaje={viajeEjemplo}
        modoSimulado
        etapaInicial="completado"
        calificarCliente={calificarCliente}
      />,
    );

    const enviar = screen.getByRole("button", { name: /enviar calificación/i });
    expect(enviar).toBeDisabled();
    await user.click(screen.getByRole("radio", { name: "4 estrellas" }));
    await user.type(
      screen.getByRole("textbox", { name: /comentario opcional/i }),
      "Muy buen viaje",
    );
    expect(enviar).toBeEnabled();

    await user.click(enviar);
    await act(async () => {
      resolverCalificacion?.();
    });

    await waitFor(() => {
      expect(calificarCliente).toHaveBeenCalledWith({
        id_viaje: uid(5521),
        id_cliente: uid(501),
        puntaje_cli: 4,
        comentario_cli: "Muy buen viaje",
      });
    });
    expect(screen.getByText(/gracias por calificar/i)).toBeInTheDocument();
    expect(pushMock).toHaveBeenCalledWith("/solicitudes");
  });

  it("conserva el formulario y permite reintentar si falla el envío de la calificación", async () => {
    const user = userEvent.setup();
    const calificarCliente = vi
      .fn()
      .mockRejectedValueOnce(new Error("M3 no disponible"));
    render(
      <ViajeEnCurso
        viaje={viajeEjemplo}
        modoSimulado
        etapaInicial="completado"
        calificarCliente={calificarCliente}
      />,
    );

    await user.click(screen.getByRole("radio", { name: "5 estrellas" }));
    await user.click(screen.getByRole("button", { name: /enviar calificación/i }));

    expect(await screen.findByRole("alert")).toHaveTextContent(/el servicio no disponible/i);
    expect(screen.getByRole("heading", { name: /calificá al cliente/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /enviar calificación/i })).toBeEnabled();
    expect(pushMock).not.toHaveBeenCalled();
  });

  it("permite omitir la calificación y volver a solicitudes", async () => {
    const user = userEvent.setup();
    render(
      <ViajeEnCurso
        viaje={viajeEjemplo}
        modoSimulado
        etapaInicial="completado"
        calificarCliente={vi.fn()}
      />,
    );

    await user.click(screen.getByRole("button", { name: /ahora no/i }));

    expect(pushMock).toHaveBeenCalledWith("/solicitudes");
  });

  it("cancela el viaje y elimina los controles de acción", async () => {
    const user = userEvent.setup();
    const finalizarViaje = vi.fn().mockResolvedValue(undefined);
    render(
      <ViajeEnCurso
        viaje={viajeEjemplo}
        modoSimulado
        finalizarViaje={finalizarViaje}
      />,
    );

    await user.click(screen.getByRole("button", { name: /cancelar viaje/i }));

    expect(screen.getByRole("status")).toHaveTextContent("Viaje cancelado");
    expect(finalizarViaje).toHaveBeenCalledWith({ estado: "DISPONIBLE" });
    expect(screen.queryByRole("button", { name: /registrar llegada/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /cancelar viaje/i })).not.toBeInTheDocument();
  });

  it("conserva el estado y muestra el error si falla la cancelación", async () => {
    const user = userEvent.setup();
    const finalizarViaje = vi.fn().mockRejectedValue(new Error("M3 no disponible"));
    render(
      <ViajeEnCurso
        viaje={viajeEjemplo}
        modoSimulado
        finalizarViaje={finalizarViaje}
      />,
    );

    await user.click(screen.getByRole("button", { name: /cancelar viaje/i }));

    expect(await screen.findByRole("alert")).toHaveTextContent(/el servicio no disponible/i);
    expect(screen.getByRole("status")).toHaveTextContent("Oferta aceptada");
    expect(screen.getByRole("button", { name: /registrar llegada/i })).toBeEnabled();
  });
});

describe("Reintento de cancelación real", () => {
  it.each([
    { status: 400, incierto: false },
    { status: 409, incierto: false },
    { status: 503, incierto: true },
  ])("permite corregir un motivo inválido con status $status", async ({ status, incierto }) => {
    const cancelarViajeReal = vi.fn()
      .mockResolvedValueOnce({
        ok: false,
        mensaje: "Elegí un motivo válido para cancelar el viaje.",
        error: { modulo: "frontend", codigo: "MOTIVO_INVALIDO", status, incierto, reintentarEnSegundos: null, mensaje: "Elegí un motivo válido para cancelar el viaje." },
      })
      .mockResolvedValueOnce({ ok: true, estado: "CANCELLED" });
    const consultarEstadoReal = vi.fn();
    render(<ViajeEnCurso
      viaje={{ ...viajeEjemplo, estado_m6: "PENDING_ARRIVAL" }}
      cancelarViajeReal={cancelarViajeReal}
      consultarEstadoReal={consultarEstadoReal}
      modoSimulado={false}
    />);

    const motivo = screen.getByLabelText(/motivo de cancelación/i);
    const cancelar = screen.getByRole("button", { name: /cancelar viaje/i });
    fireEvent.change(motivo, { target: { value: "VEHICLE_PROBLEM" } });
    fireEvent.click(cancelar);
    expect(await screen.findByRole("alert")).toHaveTextContent(/motivo válido/i);
    expect(cancelar).toBeEnabled();
    fireEvent.change(motivo, { target: { value: "OTHER" } });
    fireEvent.click(cancelar);

    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("Cancelado"));
    expect(cancelarViajeReal).toHaveBeenLastCalledWith("OTHER", expect.any(String));
    expect(cancelarViajeReal).toHaveBeenCalledTimes(2);
    expect(consultarEstadoReal).not.toHaveBeenCalled();
  });
});

describe("ViajeEnCurso — calificación real (T922-T925)", () => {
  const viajeCompletado: ViajeDetalle = {
    id_viaje: uid(5521),
    id_cliente: uid(501),
    id_conductor: uid(1),
    estado_m6: "COMPLETED",
    pasajero: "Laura Gómez",
    origen: "Av. San Martín 1540",
    destino: "Maipú 850",
  };

  function errorM3(overrides: Partial<ErrorIntegracion> = {}): ErrorIntegracion {
    return {
      modulo: "M3",
      status: 502,
      codigo: "CALIFICACION_NO_CONFIRMADA",
      mensaje: "M3 devolvió una calificación inconsistente. Podés reenviar la misma calificación.",
      reintentarEnSegundos: null,
      incierto: true,
      ...overrides,
    };
  }

  function renderizarReal(
    calificarClienteReal: ViajeEnCursoProps["calificarClienteReal"],
    viaje: ViajeDetalle = viajeCompletado,
  ) {
    render(
      <ViajeEnCurso
        viaje={viaje}
        modoSimulado={false}
        calificarClienteReal={calificarClienteReal}
      />,
    );
  }

  function enviarCalificacion(estrellas = 4, comentario?: string) {
    fireEvent.click(screen.getByRole("radio", { name: `${estrellas} estrellas` }));
    if (comentario !== undefined) {
      fireEvent.change(
        screen.getByRole("textbox", { name: /comentario opcional/i }),
        { target: { value: comentario } },
      );
    }
    const boton = screen.getByRole("button", { name: /enviar calificación/i });
    fireEvent.submit(boton.closest("form")!);
    return boton;
  }

  it("[T922] rechaza un comentario de 501 puntos de código sin llamar a la acción", async () => {
    const calificarClienteReal = vi.fn();
    renderizarReal(calificarClienteReal);

    enviarCalificacion(4, "👍".repeat(501));

    expect(
      await screen.findByText(/no puede superar 500 caracteres/i),
    ).toBeInTheDocument();
    expect(calificarClienteReal).not.toHaveBeenCalled();
  });

  it("[T924] ante un conflicto de M3 muestra el error y bloquea el reenvío", async () => {
    const calificarClienteReal = vi.fn().mockResolvedValue({
      ok: false,
      conflicto: true,
      mensaje: "Este viaje ya tiene una calificación distinta.",
      error: errorM3({
        status: 409,
        codigo: "CALIFICACION_DUPLICADA",
        incierto: false,
        mensaje: "Este viaje ya tiene una calificación distinta.",
      }),
    });
    renderizarReal(calificarClienteReal);

    const boton = enviarCalificacion();

    expect(
      await screen.findByText(/ya tiene una calificación distinta/i),
    ).toBeInTheDocument();
    expect(screen.getByRole("group", { name: /puntaje/i })).toBeDisabled();
    expect(boton).toBeDisabled();

    fireEvent.submit(boton.closest("form")!);
    expect(calificarClienteReal).toHaveBeenCalledTimes(1);
  });

  it("[T924] con Retry-After bloquea el envío hasta que venza el plazo", async () => {
    vi.useFakeTimers();
    try {
      const calificarClienteReal = vi.fn().mockResolvedValue({
        ok: false,
        conflicto: false,
        mensaje:
          "Se alcanzó el límite de solicitudes. Esperá antes de volver a consultar.",
        error: errorM3({
          status: 429,
          codigo: null,
          incierto: false,
          reintentarEnSegundos: 60,
          mensaje: "Se alcanzó el límite de solicitudes. Esperá antes de volver a consultar.",
        }),
      });
      renderizarReal(calificarClienteReal);

      let boton!: HTMLElement;
      await act(async () => { boton = enviarCalificacion(); });

      expect(
        screen.getByText(/límite de solicitudes/i),
      ).toBeInTheDocument();
      expect(boton).toBeDisabled();

      fireEvent.submit(boton.closest("form")!);
      expect(calificarClienteReal).toHaveBeenCalledTimes(1);

      await act(async () => { await vi.advanceTimersByTimeAsync(59_999); });
      expect(boton).toBeDisabled();
      await act(async () => { await vi.advanceTimersByTimeAsync(1); });
      expect(boton).toBeEnabled();
    } finally {
      vi.useRealTimers();
    }
  });

  it("[T924][T925] tras una respuesta incierta bloquea el formulario y permite reenviar los mismos datos", async () => {
    const calificarClienteReal = vi
      .fn()
      .mockResolvedValueOnce({
        ok: false,
        conflicto: false,
        mensaje:
          "M3 devolvió una calificación inconsistente. Podés reenviar la misma calificación.",
        error: errorM3(),
      })
      .mockResolvedValueOnce({ ok: true });
    renderizarReal(calificarClienteReal);

    const boton = enviarCalificacion(4, "Puntual");

    expect(
      await screen.findByText(/podés reenviar la misma calificación/i),
    ).toBeInTheDocument();
    expect(screen.getByRole("group", { name: /puntaje/i })).toBeDisabled();
    expect(screen.getByRole("radio", { name: "5 estrellas" })).toBeDisabled();
    expect(boton).toBeEnabled();

    fireEvent.submit(boton.closest("form")!);

    await waitFor(() => expect(calificarClienteReal).toHaveBeenCalledTimes(2));
    expect(calificarClienteReal.mock.calls[1][0]).toEqual({
      puntaje_cli: 4,
      comentario_cli: "Puntual",
    });
    expect(
      await screen.findByText(/gracias por calificar al cliente/i),
    ).toBeInTheDocument();
  });
});

describe("ViajeEnCurso — viaje cerrado", () => {
  const completado = { id_viaje: "20a158ec-0000-4000-8000-000000000001", estado_m6: "COMPLETED" as const };

  it("tras calificar vuelve al inicio con un aviso", async () => {
    const calificar = vi.fn().mockResolvedValue({ ok: true });
    const liberar = vi.fn().mockResolvedValue({ ok: true });
    render(<ViajeEnCurso viaje={completado} modoSimulado={false} calificarClienteReal={calificar} liberarConductorReal={liberar} />);

    fireEvent.click(screen.getByRole("radio", { name: "5 estrellas" }));
    fireEvent.click(screen.getByRole("button", { name: "Enviar calificación" }));

    expect(await screen.findByText("Sin viaje en curso")).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("Gracias por calificar al cliente.");
    expect(screen.getByRole("link", { name: "Ver pedidos" })).toHaveAttribute("href", "/solicitudes");
    expect(liberar).toHaveBeenCalledOnce();
  });

  it("no muestra pasajero si no hay datos", () => {
    render(<ViajeEnCurso viaje={completado} modoSimulado={false} />);

    expect(screen.queryByText(/pasajero asignado/i)).not.toBeInTheDocument();
  });
});

describe("ViajeEnCurso — inicio del viaje sin QR (demo)", () => {
  const llegado = { id_viaje: "20a158ec-0000-4000-8000-000000000001", estado_m6: "DRIVER_ARRIVED" as const };

  it("ofrece Iniciar viaje tras la llegada y pasa a En viaje", async () => {
    const iniciar = vi.fn().mockResolvedValue({ ok: true, estado: "IN_PROGRESS" });
    render(<ViajeEnCurso viaje={llegado} modoSimulado={false} inicioSinQr iniciarViajeReal={iniciar} completarViajeReal={vi.fn()} />);

    fireEvent.click(screen.getByRole("button", { name: "Iniciar viaje" }));

    expect(await screen.findByText("Estado del viaje: En viaje")).toBeInTheDocument();
    expect(iniciar).toHaveBeenCalledWith(expect.any(String));
    expect(screen.getByRole("button", { name: "Finalizar viaje" })).toBeEnabled();
    expect(screen.queryByRole("button", { name: "Iniciar viaje" })).not.toBeInTheDocument();
  });

  it("no ofrece Iniciar viaje sin el modo sin QR", () => {
    render(<ViajeEnCurso viaje={llegado} modoSimulado={false} iniciarViajeReal={vi.fn()} />);

    expect(screen.queryByRole("button", { name: "Iniciar viaje" })).not.toBeInTheDocument();
  });
});
