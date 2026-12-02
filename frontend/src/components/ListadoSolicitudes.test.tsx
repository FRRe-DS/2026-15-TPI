import { beforeEach, describe, it, expect, vi, afterEach } from "vitest";
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import {
  ListadoSolicitudes,
  type ReintentarActualizacion,
  type ResponderSolicitud,
} from "./ListadoSolicitudes";
import { ErrorApi } from "../lib/api";
import { normalizarError } from "../lib/errorIntegracion";
import type { Solicitud, TipoVehiculo } from "../lib/tipos";
import { uid } from "../mocks/ids.mock";

const { pushMock } = vi.hoisted(() => ({
  pushMock: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: pushMock }),
}));

/** Oferta M3 3.0.1; el cast desaparece cuando T010 actualiza `Solicitud`. */
function crearOferta(
  numero: number,
  estado: "PENDIENTE" | "VENCIDA",
  venceEn: string,
  tipo: TipoVehiculo = "AUTO",
): Solicitud {
  return {
    oferta_id: uid(numero),
    solicitud_id: uid(400 + numero),
    id_conductor: uid(1),
    tipo_vehiculo: tipo,
    origen_latitud: -34.6037,
    origen_longitud: -58.3816,
    destino_latitud: -34.6083,
    destino_longitud: -58.3712,
    estado,
    vence_en: venceEn,
  } as unknown as Solicitud;
}

function crearResponder(): ReturnType<typeof vi.fn<ResponderSolicitud>> {
  return vi.fn<ResponderSolicitud>();
}

function crearReintentar(): ReturnType<typeof vi.fn<ReintentarActualizacion>> {
  return vi.fn<ReintentarActualizacion>();
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-11-13T12:00:00Z"));
});

afterEach(() => {
  vi.useRealTimers();
  vi.clearAllMocks();
  vi.restoreAllMocks();
});

describe("ListadoSolicitudes con ofertas M3 3.0.1", () => {
  it("muestra los campos de la oferta y solo permite responder la PENDIENTE vigente", () => {
    const ofertas = [
      crearOferta(341, "PENDIENTE", "2026-11-13T12:00:30Z"),
      crearOferta(342, "VENCIDA", "2026-11-13T11:59:00Z", "MOTO"),
    ];

    render(
      <ListadoSolicitudes
        solicitudes={ofertas}
        responder={crearResponder()}
      />,
    );

    const pendiente = screen.getAllByRole("listitem").find((item) =>
      item.textContent?.includes(uid(341).slice(-8)),
    );
    expect(pendiente).toBeDefined();
    expect(pendiente).toHaveTextContent(uid(341).slice(-8));
    expect(pendiente).toHaveTextContent(uid(741).slice(-8));
    expect(pendiente).toHaveTextContent("AUTO");
    expect(
      within(pendiente!).getByRole("button", { name: /aceptar/i }),
    ).toBeEnabled();
    expect(
      within(pendiente!).getByRole("button", { name: /rechazar/i }),
    ).toBeEnabled();

    const vencida = screen.getAllByRole("listitem").find((item) =>
      item.textContent?.includes(uid(342).slice(-8)),
    );
    expect(vencida).toBeDefined();
    expect(vencida).toHaveTextContent("VENCIDA");
    expect(vencida).toHaveTextContent("MOTO");
    expect(within(vencida!).queryByRole("button", { name: /aceptar/i })).toBeNull();
    expect(within(vencida!).queryByRole("button", { name: /rechazar/i })).toBeNull();

    expect(screen.getAllByRole("button", { name: /aceptar/i })).toHaveLength(1);
    expect(screen.getAllByRole("button", { name: /rechazar/i })).toHaveLength(1);
  });

  it("muestra PENDIENTE solo mientras la oferta no venció", () => {
    render(
      <ListadoSolicitudes
        solicitudes={[
          crearOferta(341, "PENDIENTE", "2026-11-13T12:00:30Z"),
        ]}
        responder={crearResponder()}
      />,
    );

    expect(screen.getByText("PENDIENTE")).toBeInTheDocument();
    expect(screen.getByText("Vence en 30 s")).toBeInTheDocument();
  });

  it("hace la cuenta regresiva y deshabilita las acciones al vencer", () => {
    render(
      <ListadoSolicitudes
        solicitudes={[
          crearOferta(341, "PENDIENTE", "2026-11-13T12:00:30Z"),
        ]}
        responder={crearResponder()}
      />,
    );

    expect(screen.getByText("Vence en 30 s")).toBeInTheDocument();

    act(() => {
      vi.advanceTimersByTime(10_000);
    });
    expect(screen.getByText("Vence en 20 s")).toBeInTheDocument();

    act(() => {
      vi.advanceTimersByTime(20_000);
    });

    expect(screen.getByText(/oferta vencida/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /aceptar/i })).toBeDisabled();
    expect(screen.getByRole("button", { name: /rechazar/i })).toBeDisabled();
  });

  it("no habilita acciones para una oferta VENCIDA aunque su fecha sea futura", () => {
    render(
      <ListadoSolicitudes
        solicitudes={[
          crearOferta(343, "VENCIDA", "2026-11-13T12:05:00Z"),
        ]}
        responder={crearResponder()}
      />,
    );

    expect(screen.queryByRole("button", { name: /aceptar/i })).toBeNull();
    expect(screen.queryByRole("button", { name: /rechazar/i })).toBeNull();
    expect(screen.getByText("VENCIDA")).toBeInTheDocument();
  });

  it("envía la respuesta con los ids de M5 y navega solo cuando M5 acepta", async () => {
    const responder = crearResponder().mockImplementation(async (oferta_id, cuerpo) => {
      const datos = cuerpo as unknown as Record<string, unknown>;
      return {
        ...crearOferta(341, "PENDIENTE", "2026-11-13T12:00:30Z"),
        oferta_id,
        estado: datos.respuesta === "aceptado" ? "ACEPTADO" : "RECHAZADO",
      } as unknown as Solicitud;
    });

    render(
      <ListadoSolicitudes
        solicitudes={[crearOferta(341, "PENDIENTE", "2026-11-13T12:00:30Z")]}
        responder={responder}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: /aceptar/i }));

    await waitFor(() => expect(responder).toHaveBeenCalledTimes(1));

    const [oferta_id, cuerpo] = responder.mock.calls[0];
    const datos = cuerpo as unknown as Record<string, unknown>;
    expect(oferta_id).toBe(uid(341));
    expect(datos.oferta_id).toBe(uid(341));
    expect(datos.solicitud_id).toBe(uid(741));
    expect(datos.id_conductor).toBe(uid(1));
    expect(datos.respuesta).toBe("aceptado");
    expect(pushMock).toHaveBeenCalledWith(`/viaje?oferta=${uid(341)}`);
  });

  it("muestra ACEPTADO con la sincronización M3 pendiente y reintenta con ambos ids", async () => {
    const reintentar = crearReintentar().mockResolvedValue({
      oferta_id: uid(341),
      solicitud_id: uid(741),
      id_conductor: uid(1),
      respuesta: "aceptado",
      estado: "OCUPADO",
      error_estado: null,
    });
    const aceptada = {
      ...crearOferta(341, "PENDIENTE", "2026-11-13T12:00:30Z"),
      estado: "ACEPTADO",
      hora_rta: "2026-11-13T11:59:59Z",
      error_estado:
        "Asignación confirmada por M5. El estado operativo en M3 sigue pendiente de sincronización.",
    } as Solicitud;

    render(
      <ListadoSolicitudes
        solicitudes={[aceptada]}
        reintentarActualizacion={reintentar}
      />,
    );

    expect(screen.getByText("ACEPTADO")).toBeInTheDocument();
    expect(screen.queryByText("OCUPADO")).not.toBeInTheDocument();
    expect(screen.getByRole("alert")).toHaveTextContent(
      /asignación confirmada por M5/i,
    );

    fireEvent.click(
      screen.getByRole("button", { name: /reintentar actualización/i }),
    );

    await waitFor(() =>
      expect(reintentar).toHaveBeenCalledWith(uid(341), uid(741)),
    );
    await waitFor(() => expect(screen.getByText("OCUPADO")).toBeInTheDocument());
    expect(
      screen.queryByText(/pendiente de sincronización/i),
    ).not.toBeInTheDocument();
  });

  it("en modo real ofrece reintentar contra M3 y no manda a /viaje", async () => {
    const reintentar = crearReintentar().mockResolvedValue({
      oferta_id: uid(341),
      solicitud_id: uid(741),
      estado: "OCUPADO",
      error_estado: null,
    });
    const aceptada = {
      ...crearOferta(341, "PENDIENTE", "2026-11-13T12:00:30Z"),
      estado: "ACEPTADO",
      hora_rta: "2026-11-13T11:59:59Z",
      error_estado: "Asignación confirmada por M5. El estado operativo en M3 sigue pendiente de sincronización.",
    } as Solicitud;

    render(<ListadoSolicitudes modoReal solicitudes={[aceptada]} reintentarActualizacion={reintentar} />);

    expect(screen.queryByRole("button", { name: /consultar aceptación/i })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /reintentar actualización/i }));

    await waitFor(() => expect(reintentar).toHaveBeenCalledWith(uid(341), uid(741)));
    await waitFor(() => expect(screen.getByText("OCUPADO")).toBeInTheDocument());
    expect(pushMock).toHaveBeenCalledWith(`/viaje?oferta=${uid(341)}`);
  });

  it("si el reintento devuelve el fallo de M3 con espera, muestra el motivo y deshabilita el botón", async () => {
    const reintentar = crearReintentar().mockResolvedValue({
      oferta_id: uid(341),
      solicitud_id: uid(741),
      estado: "ACEPTADO",
      error_estado: "Asignación confirmada por M5. El estado operativo en M3 sigue pendiente de sincronización. Demasiadas solicitudes.",
      falloEstado: {
        modulo: "M3", status: 429, codigo: "TOO_MANY_REQUESTS",
        mensaje: "Demasiadas solicitudes.", reintentarDesde: Date.now() + 60_000, incierto: false,
      },
    });
    const aceptada = {
      ...crearOferta(341, "PENDIENTE", "2026-11-13T12:00:30Z"),
      estado: "ACEPTADO",
      hora_rta: "2026-11-13T11:59:59Z",
      error_estado: "Asignación confirmada por M5. El estado operativo en M3 sigue pendiente de sincronización.",
    } as Solicitud;

    render(<ListadoSolicitudes modoReal solicitudes={[aceptada]} reintentarActualizacion={reintentar} />);
    fireEvent.click(screen.getByRole("button", { name: /reintentar actualización/i }));

    expect(await screen.findByText(/la espera hasta las .* aplica a M3/i)).toBeInTheDocument();
    expect(screen.getByRole("alert")).toHaveTextContent(/demasiadas solicitudes/i);
    expect(screen.getByRole("button", { name: /reintentar actualización/i })).toBeDisabled();
    expect(pushMock).not.toHaveBeenCalled();
  });

  it("si M5 no confirma la aceptación lo dice y no habla de M3", async () => {
    const reintentar = crearReintentar().mockResolvedValue({
      oferta_id: uid(341),
      solicitud_id: uid(741),
      estado: "ACEPTADO",
      error_estado: "No se pudo verificar la aceptación en M5. M5 no confirma que esta oferta esté aceptada por vos.",
      falloEstado: {
        modulo: "M5", status: 409, codigo: "ACEPTACION_NO_VERIFICADA",
        mensaje: "M5 no confirma que esta oferta esté aceptada por vos.", reintentarDesde: null, incierto: false,
      },
    });
    const aceptada = {
      ...crearOferta(341, "PENDIENTE", "2026-11-13T12:00:30Z"),
      estado: "ACEPTADO",
      hora_rta: "2026-11-13T11:59:59Z",
      error_estado: "Asignación confirmada por M5. El estado operativo en M3 sigue pendiente de sincronización.",
    } as Solicitud;

    render(<ListadoSolicitudes modoReal solicitudes={[aceptada]} reintentarActualizacion={reintentar} />);
    fireEvent.click(screen.getByRole("button", { name: /reintentar actualización/i }));

    expect(await screen.findByText(/no se pudo verificar la aceptación en m5/i)).toBeInTheDocument();
    expect(screen.queryByText(/sigue pendiente de verificación/i)).not.toBeInTheDocument();
  });

  it("conserva la sincronización pendiente si el reintento falla", async () => {
    const reintentar = crearReintentar().mockRejectedValue(
      new ErrorApi(503, "M3 no disponible", "SERVICIO_NO_DISPONIBLE"),
    );
    const aceptada = {
      ...crearOferta(341, "PENDIENTE", "2026-11-13T12:00:30Z"),
      estado: "ACEPTADO",
      hora_rta: "2026-11-13T11:59:59Z",
      error_estado: "Asignación confirmada por M5. El estado operativo en M3 sigue pendiente de sincronización.",
    } as Solicitud;

    render(<ListadoSolicitudes solicitudes={[aceptada]} reintentarActualizacion={reintentar} />);

    fireEvent.click(screen.getByRole("button", { name: /reintentar actualización/i }));

    expect(await screen.findByText(/M3 no disponible/i)).toBeInTheDocument();
    expect(screen.getByText("ACEPTADO")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /reintentar actualización/i })).toBeEnabled();
  });

  it("mantiene el estado PENDIENTE y el error cuando M5 responde 503", async () => {
    const responder = crearResponder().mockRejectedValue(
      new ErrorApi(503, "M5 no disponible", "SERVICIO_NO_DISPONIBLE"),
    );

    render(
      <ListadoSolicitudes
        solicitudes={[crearOferta(341, "PENDIENTE", "2026-11-13T12:00:30Z")]}
        responder={responder}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: /rechazar/i }));

    expect(await screen.findByRole("alert")).toHaveTextContent(/M5 no disponible/i);
    expect(screen.getByText("PENDIENTE")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /aceptar/i })).toBeEnabled();
  });

  it("muestra «No hay ofertas» cuando la lista está vacía", () => {
    render(<ListadoSolicitudes solicitudes={[]} />);

    expect(screen.getByText("No hay ofertas")).toBeInTheDocument();
  });

  it("muestra «oferta vencida» cuando M5 responde 410", async () => {
    const responder = crearResponder().mockRejectedValue(
      new ErrorApi(410, "La oferta ya venció", "OFERTA_VENCIDA"),
    );

    render(
      <ListadoSolicitudes
        solicitudes={[crearOferta(341, "PENDIENTE", "2026-11-13T12:00:30Z")]}
        responder={responder}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: /aceptar/i }));

    expect(await screen.findByRole("alert")).toHaveTextContent(/oferta vencida/i);
  });

  it("muestra el conflicto cuando M5 responde 409", async () => {
    const responder = crearResponder().mockRejectedValue(
      new ErrorApi(409, "La oferta ya tiene respuesta", "OFERTA_CONFLICTO"),
    );

    render(
      <ListadoSolicitudes
        solicitudes={[crearOferta(341, "PENDIENTE", "2026-11-13T12:00:30Z")]}
        responder={responder}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: /rechazar/i }));

    expect(await screen.findByRole("alert")).toHaveTextContent(/conflicto/i);
  });

  it.each([
    ["ya_asignada", 409, "solicitud_no_disponible", /ya no está disponible/i],
    ["solicitud_cancelada", 409, "solicitud_no_disponible", /ya no está disponible/i],
    ["ya_aceptada", 409, "solicitud_no_disponible", /ya no está disponible/i],
    ["oferta_no_vigente", 410, "oferta_no_vigente", /ya no está vigente/i],
  ] as const)(
    "[T929] muestra el error real de M5 (%s) sin reenviar la oferta",
    async (motivo, status, codigo, texto) => {
      const responder = crearResponder().mockResolvedValue({
        fallo: normalizarError(
          Object.assign(new Error("detalle interno"), {
            name: "ErrorM5",
            status,
            codigo,
            motivo,
          }),
          "frontend",
        ),
        decisionIncierta: null,
      });

      render(
        <ListadoSolicitudes
          solicitudes={[crearOferta(341, "PENDIENTE", "2026-11-13T12:00:30Z")]}
          responder={responder}
        />,
      );

      fireEvent.click(screen.getByRole("button", { name: /aceptar/i }));

      expect(await screen.findByRole("alert")).toHaveTextContent(texto);
      expect(responder).toHaveBeenCalledTimes(1);
      expect(screen.getByRole("button", { name: /aceptar/i })).toBeEnabled();
    },
  );

  it("muestra el estado de carga", () => {
    render(<ListadoSolicitudes cargando />);

    expect(screen.getByRole("status")).toHaveTextContent(
      "Cargando ofertas...",
    );
  });

  it("muestra el estado de error", () => {
    render(
      <ListadoSolicitudes error="No se pudo conectar con la API de ofertas" />,
    );

    expect(screen.getByRole("alert")).toHaveTextContent(
      /No se pudo conectar con la API de ofertas/,
    );
  });
});
