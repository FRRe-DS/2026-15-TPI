import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import Page from "./page";
import * as apiM3 from "../../lib/api";
import * as apiM6Module from "../../lib/api.m6";
import * as aceptacionM5Module from "../../lib/aceptacionM5";
import * as credencialM6Module from "../../lib/credencialM6";
import { NOMBRE_COOKIE_SESION } from "../../lib/sesion";
import type { ResultadoAccionViaje } from "../../lib/accionesViaje";
import type { UbicacionConductorRequest } from "../../lib/tipos";
import { MOCK_UBICACION } from "../../mocks/conductor.mock";
import { uid } from "../../mocks/ids.mock";

const { cookiesMock, getCookieMock, redirectMock, pushMock, refreshMock } = vi.hoisted(
  () => ({
    cookiesMock: vi.fn(),
    getCookieMock: vi.fn(),
    redirectMock: vi.fn(),
    pushMock: vi.fn(),
    refreshMock: vi.fn(),
  }),
);

vi.mock("next/headers", () => ({
  cookies: cookiesMock,
}));

vi.mock("next/navigation", () => ({
  redirect: redirectMock,
  useRouter: () => ({ push: pushMock, replace: vi.fn(), refresh: refreshMock }),
}));

function crearToken(payload: Record<string, unknown>): string {
  const parte = (objeto: unknown) =>
    Buffer.from(JSON.stringify(objeto)).toString("base64url");
  return `${parte({ alg: "none", typ: "JWT" })}.${parte(payload)}.firma`;
}

const segundosAhora = () => Math.floor(Date.now() / 1000);

const tokenVigente = () =>
  crearToken({ id_conductor: uid(1), exp: segundosAhora() + 300 });

function simularCookie(token: string | null) {
  getCookieMock.mockImplementation((nombre: string) =>
    token !== null && nombre === NOMBRE_COOKIE_SESION
      ? { name: nombre, value: token }
      : undefined,
  );
  cookiesMock.mockResolvedValue({ get: getCookieMock });
}

function aceptacionVerificada(
  overrides: Partial<aceptacionM5Module.OfertaAceptadaVerificada> = {},
): aceptacionM5Module.OfertaAceptadaVerificada {
  return {
    oferta_id: uid(101),
    solicitud_id: uid(201),
    id_conductor: uid(1),
    ...overrides,
  };
}

function viajeM6(overrides: Partial<apiM6Module.ViajeM6> = {}) {
  return {
    id: uid(9001),
    requestId: uid(201),
    state: "IN_PROGRESS" as const,
    clientId: uid(501),
    driverId: uid(1),
    originAddress: "Origen M6",
    destinationAddress: "Destino M6",
    originLatitude: -27.4511,
    originLongitude: -58.9867,
    destinationLatitude: -27.46,
    destinationLongitude: -58.99,
    ...overrides,
  };
}

function mockAceptacionVerificada(
  overrides: Partial<aceptacionM5Module.OfertaAceptadaVerificada> = {},
) {
  return vi
    .spyOn(aceptacionM5Module, "verificarOfertaAceptadaM5")
    .mockResolvedValue(aceptacionVerificada(overrides));
}

describe("Página de Viaje (Server Component)", () => {
  const originalUseMock = process.env.USE_MOCK;

  beforeEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
    process.env.USE_MOCK = originalUseMock;
    vi.resetAllMocks();
  });

  it("en modo mock (USE_MOCK=true) renderiza el viaje simulado sin llamar a la API", async () => {
    process.env.USE_MOCK = "true";

    const pagina = await Page();
    render(pagina);

    expect(screen.getByText(/Viaje #00005521/i)).toBeInTheDocument();
    expect(screen.getByText("Oferta aceptada")).toBeInTheDocument();
    expect(screen.getByText(/Laura Gómez/i)).toBeInTheDocument();
    expect(screen.getByText("Ubicación actual")).toBeInTheDocument();
    expect(screen.getByText(String(MOCK_UBICACION.latitud))).toBeInTheDocument();
    expect(screen.getByText(String(MOCK_UBICACION.longitud))).toBeInTheDocument();
  });

  it("abre el viaje asociado por id_viaje a la oferta aceptada, no por el ID de oferta", async () => {
    process.env.USE_MOCK = "true";

    const pagina = await Page({
      searchParams: Promise.resolve({ oferta: uid(340) }),
    });
    render(pagina);

    expect(screen.getByText(/Viaje #00005521/i)).toBeInTheDocument();
    expect(screen.queryByText(/Viaje #00000340/i)).not.toBeInTheDocument();
    expect(screen.getByText("Ubicación actual")).toBeInTheDocument();
  });

  it("abre el viaje demo asociado al reintento de sincronización", async () => {
    process.env.USE_MOCK = "true";
    render(await Page({ searchParams: Promise.resolve({ oferta: uid(344) }) }));

    expect(screen.getByText(/Viaje #00005525/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /registrar llegada/i })).toBeEnabled();
  });

  it("no abre un viaje para una oferta pendiente", async () => {
    process.env.USE_MOCK = "true";

    const pagina = await Page({
      searchParams: Promise.resolve({ oferta: uid(341) }),
    });
    render(pagina);

    expect(screen.getByText("Sin viaje en curso")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /registrar llegada/i })).not.toBeInTheDocument();
  });

  it("no presenta token QR, distancia ni motivo mock como datos reales", async () => {
    process.env.USE_MOCK = "true";
    render(await Page());

    expect(screen.queryByText(/verificationToken|distanceKm|motivo/i)).not.toBeInTheDocument();
  });

  it("no muestra otro viaje si la oferta solicitada no existe", async () => {
    process.env.USE_MOCK = "true";

    const pagina = await Page({
      searchParams: Promise.resolve({ oferta: uid(999) }),
    });
    render(pagina);

    expect(screen.getByText("Sin viaje en curso")).toBeInTheDocument();
    expect(screen.queryByText(/Viaje #00005521/i)).not.toBeInTheDocument();
  });

  it("sin sesión en modo real redirige a /login", async () => {
    process.env.USE_MOCK = "false";
    simularCookie(null);
    redirectMock.mockImplementation(() => {
      throw new Error("NEXT_REDIRECT");
    });

    await expect(Page()).rejects.toThrow("NEXT_REDIRECT");
    expect(redirectMock).toHaveBeenCalledWith("/login");
  });

  it("sin query no muestra un viaje si el conductor no tiene una oferta aceptada", async () => {
    process.env.USE_MOCK = "false";
    simularCookie(tokenVigente());

    const buscarAceptada = vi
      .spyOn(aceptacionM5Module, "buscarOfertaAceptadaM5")
      .mockResolvedValue(null);
    const verificarAceptacion = vi.spyOn(
      aceptacionM5Module,
      "verificarOfertaAceptadaM5",
    );
    const obtenerCredencial = vi.spyOn(
      credencialM6Module,
      "obtenerCredencialM6",
    );
    const buscarViaje = vi.spyOn(
      apiM6Module,
      "buscarViajePorSolicitud",
    );

    render(await Page());

    expect(screen.getByRole("alert")).toHaveTextContent(
      /no hay un viaje aceptado en curso/i,
    );
    expect(buscarAceptada).toHaveBeenCalledWith(uid(1));
    expect(verificarAceptacion).not.toHaveBeenCalled();
    expect(obtenerCredencial).not.toHaveBeenCalled();
    expect(buscarViaje).not.toHaveBeenCalled();
  });

  it("sin query recupera la oferta aceptada activa y muestra el viaje de M6", async () => {
    process.env.USE_MOCK = "false";
    simularCookie(tokenVigente());

    const buscarAceptada = vi
      .spyOn(aceptacionM5Module, "buscarOfertaAceptadaM5")
      .mockResolvedValue(aceptacionVerificada());
    mockAceptacionVerificada();
    vi.spyOn(credencialM6Module, "obtenerCredencialM6").mockReturnValue({
      token: "jwt-m6-driver",
    });
    vi.spyOn(apiM6Module, "buscarViajePorSolicitud").mockResolvedValue({
      datos: viajeM6(),
      etag: '"version-7"',
    });

    render(await Page());

    expect(buscarAceptada).toHaveBeenCalledWith(uid(1));
    expect(screen.getByText(/Viaje #00009001/i)).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("bloquea el viaje real si falla la verificación en M5", async () => {
    process.env.USE_MOCK = "false";
    simularCookie(tokenVigente());

    const verificarAceptacion = vi
      .spyOn(aceptacionM5Module, "verificarOfertaAceptadaM5")
      .mockRejectedValue(
        new Error("No se pudo obtener la credencial de M5")
      );

    const obtenerCredencial = vi.spyOn(
      credencialM6Module,
      "obtenerCredencialM6",
    );

    const buscarViaje = vi.spyOn(
      apiM6Module,
      "buscarViajePorSolicitud",
    );

    render(
      await Page({
        searchParams: Promise.resolve({ oferta: uid(101) }),
      }),
    );

    expect(verificarAceptacion).toHaveBeenCalledWith(
      uid(101),
      uid(1)
    );

    expect(screen.getByRole("alert")).toHaveTextContent(
      /el servicio no disponible/i,
    );

    expect(obtenerCredencial).not.toHaveBeenCalled();
    expect(buscarViaje).not.toHaveBeenCalled();
  });
  it("bloquea el viaje real si M5 no devuelve una aceptación verificable", async () => {
    process.env.USE_MOCK = "false";
    simularCookie(tokenVigente());

    const verificarAceptacion = vi
      .spyOn(aceptacionM5Module, "verificarOfertaAceptadaM5")
      .mockResolvedValue(null);
    const buscarViaje = vi.spyOn(
      apiM6Module,
      "buscarViajePorSolicitud",
    );

    render(
      await Page({
        searchParams: Promise.resolve({ oferta: uid(101) }),
      }),
    );

    expect(verificarAceptacion).toHaveBeenCalledWith(uid(101), uid(1));
    expect(screen.getByRole("alert")).toHaveTextContent(
      /no existe una oferta aceptada verificable/i,
    );
    expect(buscarViaje).not.toHaveBeenCalled();
  });

  it("[T926] bloquea la aceptación si M5 devuelve otra oferta que la del query sin consultar M6", async () => {
    process.env.USE_MOCK = "false";
    simularCookie(tokenVigente());

    mockAceptacionVerificada({ oferta_id: uid(102) });
    const obtenerCredencial = vi.spyOn(
      credencialM6Module,
      "obtenerCredencialM6",
    );
    const buscarViaje = vi.spyOn(
      apiM6Module,
      "buscarViajePorSolicitud",
    );

    render(
      await Page({
        searchParams: Promise.resolve({ oferta: uid(101) }),
      }),
    );

    expect(obtenerCredencial).not.toHaveBeenCalled();
    expect(buscarViaje).not.toHaveBeenCalled();
    expect(screen.getByRole("alert")).toHaveTextContent(
      /no corresponde a la oferta solicitada y al conductor autenticado/i,
    );
    expect(screen.queryByText(/Viaje #00009001/i)).not.toBeInTheDocument();
  });

  it("bloquea la aceptación si no corresponde al conductor autenticado", async () => {
    process.env.USE_MOCK = "false";
    simularCookie(tokenVigente());

    mockAceptacionVerificada({ id_conductor: uid(2) });
    const buscarViaje = vi.spyOn(
      apiM6Module,
      "buscarViajePorSolicitud",
    );

    render(
      await Page({
        searchParams: Promise.resolve({ oferta: uid(101) }),
      }),
    );

    expect(screen.getByRole("alert")).toHaveTextContent(
      /no corresponde a la oferta solicitada y al conductor autenticado/i,
    );
    expect(buscarViaje).not.toHaveBeenCalled();
  });

  it("bloquea el viaje real si la sesión no tiene el rol CONDUCTOR de M6", async () => {
    process.env.USE_MOCK = "false";
    simularCookie(tokenVigente());

    mockAceptacionVerificada();
    const buscarViaje = vi.spyOn(
      apiM6Module,
      "buscarViajePorSolicitud",
    );

    render(
      await Page({
        searchParams: Promise.resolve({ oferta: uid(101) }),
      }),
    );

    expect(buscarViaje).not.toHaveBeenCalled();
    expect(screen.getByRole("alert")).toHaveTextContent(/rol CONDUCTOR/i);
    expect(screen.getByRole("alert")).not.toHaveTextContent(/\bM[1-9]\b/);
    expect(screen.queryByText(/Viaje #00009001/i)).not.toBeInTheDocument();
    expect(
      screen.queryByRole("heading", { name: /calificá al cliente/i }),
    ).not.toBeInTheDocument();
  });

  it("usa la solicitud_id exacta de la aceptación verificada y muestra solo el viaje correlacionado de M6", async () => {
    process.env.USE_MOCK = "false";
    simularCookie(tokenVigente());

    const verificarAceptacion = mockAceptacionVerificada();
    vi.spyOn(credencialM6Module, "obtenerCredencialM6").mockReturnValue({
      token: "jwt-m6-driver",
    });
    const buscarViaje = vi
      .spyOn(apiM6Module, "buscarViajePorSolicitud")
      .mockResolvedValue({
        datos: viajeM6(),
        etag: '"version-7"',
      });

    const pagina = await Page({
      searchParams: Promise.resolve({ oferta: uid(101) }),
    });
    render(pagina);

    expect(verificarAceptacion).toHaveBeenCalledWith(uid(101), uid(1));
    expect(buscarViaje).toHaveBeenCalledWith(uid(201), {
      token: "jwt-m6-driver",
    });
    expect(screen.getByText(/Viaje #00009001/i)).toBeInTheDocument();
    expect(screen.queryByText(/Viaje #00007777/i)).not.toBeInTheDocument();
    expect(screen.getByText(/Origen M6/i)).toBeInTheDocument();
    expect(screen.getByText(/Destino M6/i)).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("[T927] la correlación depende solo del query `oferta`", async () => {
    process.env.USE_MOCK = "false";
    simularCookie(tokenVigente());

    const verificarAceptacion = mockAceptacionVerificada();
    vi.spyOn(credencialM6Module, "obtenerCredencialM6").mockReturnValue({
      token: "jwt-m6-driver",
    });
    const buscarViaje = vi
      .spyOn(apiM6Module, "buscarViajePorSolicitud")
      .mockResolvedValue({
        datos: viajeM6(),
        etag: '"version-7"',
      });

    // Dos invocaciones independientes, con objetos de searchParams distintos:
    // la correlación se deriva del query `oferta`, no de un estado en memoria
    // que se arrastre entre renders.
    const primera = render(
      await Page({ searchParams: Promise.resolve({ oferta: uid(101) }) }),
    );
    expect(verificarAceptacion).toHaveBeenNthCalledWith(1, uid(101), uid(1));
    expect(buscarViaje).toHaveBeenNthCalledWith(1, uid(201), {
      token: "jwt-m6-driver",
    });
    expect(screen.getByText(/Viaje #00009001/i)).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    primera.unmount();

    render(await Page({ searchParams: Promise.resolve({ oferta: uid(101) }) }));
    expect(verificarAceptacion).toHaveBeenNthCalledWith(2, uid(101), uid(1));
    expect(buscarViaje).toHaveBeenNthCalledWith(2, uid(201), {
      token: "jwt-m6-driver",
    });
    expect(screen.getByText(/Viaje #00009001/i)).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("no abre otro viaje si M6 no devuelve una coincidencia exacta", async () => {
    process.env.USE_MOCK = "false";
    simularCookie(tokenVigente());

    mockAceptacionVerificada();
    vi.spyOn(credencialM6Module, "obtenerCredencialM6").mockReturnValue({
      token: "jwt-m6-driver",
    });
    vi.spyOn(apiM6Module, "buscarViajePorSolicitud").mockResolvedValue(null);

    render(
      await Page({
        searchParams: Promise.resolve({ oferta: uid(101) }),
      }),
    );

    expect(screen.getByRole("alert")).toHaveTextContent(
      /correlación autorizada y exacta/i,
    );
    expect(screen.queryByText(/Viaje #00007777/i)).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /finalizar viaje/i }),
    ).not.toBeInTheDocument();
  });

  it("muestra el detalle de la oferta aceptada si M6 no la correlaciona", async () => {
    process.env.USE_MOCK = "false";
    simularCookie(tokenVigente());

    mockAceptacionVerificada();
    vi.spyOn(credencialM6Module, "obtenerCredencialM6").mockReturnValue({
      token: "jwt-m6-driver",
    });
    vi.spyOn(apiM6Module, "buscarViajePorSolicitud").mockResolvedValue(null);
    vi.spyOn(apiM3, "listarSolicitudes").mockResolvedValue([
      {
        oferta_id: uid(101),
        solicitud_id: uid(201),
        id_conductor: uid(1),
        tipo_vehiculo: "AUTO",
        origen_latitud: -31.6107,
        origen_longitud: -60.6973,
        destino_latitud: -31.7333,
        destino_longitud: -60.5297,
        estado: "PENDIENTE",
        vence_en: "2035-12-31T23:59:00Z",
        id: uid(101),
        id_viaje: null,
      },
    ]);

    render(
      await Page({
        searchParams: Promise.resolve({ oferta: uid(101) }),
      }),
    );

    expect(screen.getByText(/Origen \(-31\.61070, -60\.69730\)/)).toBeInTheDocument();
    expect(screen.getByText(/Destino \(-31\.73330, -60\.52970\)/)).toBeInTheDocument();
    expect(screen.getByRole("alert")).toHaveTextContent(
      /correlación autorizada y exacta/i,
    );
  });

  it("falla cerrado si M6 devuelve más de un viaje para la misma solicitud", async () => {
    process.env.USE_MOCK = "false";
    simularCookie(tokenVigente());

    mockAceptacionVerificada();
    vi.spyOn(credencialM6Module, "obtenerCredencialM6").mockReturnValue({
      token: "jwt-m6-driver",
    });
    vi.spyOn(apiM6Module, "buscarViajePorSolicitud").mockRejectedValue(
      new apiM6Module.ErrorM6(
        409,
        "M6 devolvió más de un viaje para la misma solicitud.",
        { codigo: "CORRELACION_AMBIGUA" },
      ),
    );

    render(
      await Page({
        searchParams: Promise.resolve({ oferta: uid(101) }),
      }),
    );

    expect(screen.getByRole("alert")).toHaveTextContent(/más de un viaje/i);
    expect(screen.queryByRole("button", { name: /finalizar viaje/i })).not.toBeInTheDocument();
  });

  it("si M6 falla muestra el estado de error", async () => {
    process.env.USE_MOCK = "false";
    simularCookie(tokenVigente());

    mockAceptacionVerificada();
    vi.spyOn(credencialM6Module, "obtenerCredencialM6").mockReturnValue({
      token: "jwt-m6-driver",
    });
    vi.spyOn(apiM6Module, "buscarViajePorSolicitud").mockRejectedValue(
      new apiM6Module.ErrorM6(503, "Error de prueba al conectar con M6"),
    );

    const pagina = await Page({
      searchParams: Promise.resolve({ oferta: uid(101) }),
    });
    render(pagina);

    expect(screen.getByRole("alert")).toHaveTextContent(
      /el servicio no disponible/i,
    );
  });
});

describe("Acciones del viaje real", () => {
  const tripId = uid(9001);
  const credencial = { token: "jwt-m6-driver" };
  const version = { ...credencial, ifMatch: '"7"' };

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    refreshMock.mockClear();
  });

  async function abrir(
    estado: apiM6Module.EstadoViajeM6,
    estadoM3?: string,
  ) {
    vi.stubEnv("USE_MOCK", "false");
    simularCookie(tokenVigente());
    mockAceptacionVerificada();
    const estadoSpy = vi.spyOn(apiM3, "obtenerEstado");
    if (estadoM3) {
      estadoSpy.mockResolvedValue({ estado: estadoM3 } as never);
    } else {
      estadoSpy.mockRejectedValue(new Error("sin estado"));
    }
    vi.spyOn(credencialM6Module, "obtenerCredencialM6").mockReturnValue(credencial);
    const buscarViaje = vi.spyOn(apiM6Module, "buscarViajePorSolicitud").mockResolvedValue({
      datos: viajeM6({ state: estado }),
    });
    const obtener = vi.spyOn(apiM6Module, "obtenerViaje").mockResolvedValue({
      datos: viajeM6({ state: estado }), etag: '"7"',
    });
    const listar = vi.spyOn(apiM6Module, "listarViajes").mockResolvedValue({
      datos: { items: [], page: 1, pageSize: 100, total: 0 },
    });
    const actualizar = vi
      .spyOn(apiM3, "actualizarEstado")
      .mockResolvedValue({} as never);
    const cargarPagina = () => Page({ searchParams: Promise.resolve({ oferta: uid(101) }) });
    const pagina = await cargarPagina();
    const vista = render(pagina);
    return { obtener, listar, actualizar, buscarViaje, cargarPagina, pagina, vista };
  }

  type AccionesViajeReales = {
    registrarLlegada: () => Promise<ResultadoAccionViaje>;
    iniciarViajeReal: (verificationToken: string) => Promise<ResultadoAccionViaje>;
    cancelarViajeReal: (motivo: string) => Promise<ResultadoAccionViaje>;
    completarViajeReal: (coordenadas: UbicacionConductorRequest) => Promise<ResultadoAccionViaje>;
  };

  /** Las acciones server-side se ejercitan por las props que recibe ViajeEnCurso. */
  function accionesDelViaje(pagina: Awaited<ReturnType<typeof Page>>): AccionesViajeReales {
    return pagina.props.children[1].props as AccionesViajeReales;
  }

  it.each(["COMPLETED", "CANCELLED"] as const)(
    "recupera un viaje %s al cargar y muestra el aviso de M3", async (estado) => {
      const { buscarViaje, cargarPagina, vista, actualizar } = await abrir("IN_PROGRESS");
      vista.unmount();
      buscarViaje.mockClear()
        .mockResolvedValueOnce(null)
        .mockResolvedValueOnce({ datos: viajeM6({ state: estado }) });
      render(await cargarPagina());

      expect(buscarViaje).toHaveBeenNthCalledWith(2, uid(201), credencial, ["COMPLETED", "CANCELLED"]);
      expect(screen.getByRole("status")).toHaveTextContent(estado === "COMPLETED" ? "Completado" : "Cancelado");
      expect(screen.getByRole("alert")).toHaveTextContent(/viaje finalizado/i);
      const volver = screen.getByRole("button", { name: /volver a solicitudes/i });
      expect(volver).toBeEnabled();
      expect(actualizar).not.toHaveBeenCalled();
      if (estado === "COMPLETED") {
        expect(screen.getByRole("heading", { name: /calificá al cliente/i })).toBeInTheDocument();
        expect(screen.getAllByRole("button")).toEqual([
          volver,
          screen.getByRole("button", { name: /enviar calificación/i }),
          screen.getByRole("button", { name: /ahora no/i }),
        ]);
        expect(screen.getByRole("button", { name: /enviar calificación/i })).toBeDisabled();
      } else {
        expect(screen.queryByRole("heading", { name: /calificá al cliente/i })).not.toBeInTheDocument();
        expect(screen.getAllByRole("button")).toEqual([volver]);
      }
    },
  );

  it("en un viaje completado muestra la disponibilidad real de M3", async () => {
    await abrir("COMPLETED", "DISPONIBLE");

    expect(screen.getByRole("alert")).toHaveTextContent(/viaje finalizado/i);
    expect(
      screen.queryByRole("button", { name: /quedar disponible/i }),
    ).not.toBeInTheDocument();
  });

  it("permite liberar la disponibilidad si M3 quedó OCUPADO", async () => {
    const { actualizar } = await abrir("COMPLETED", "OCUPADO");

    const boton = screen.getByRole("button", { name: /quedar disponible/i });
    fireEvent.click(boton);

    await waitFor(() => expect(actualizar).toHaveBeenCalled());
    expect(screen.getByRole("alert")).toHaveTextContent(/viaje finalizado/i);
  });

  it.each([undefined, "ESTADO_DESCONOCIDO"])(
    "bloquea controles del viaje real con estado inválido: %s", async (estado) => {
      await abrir(estado as apiM6Module.EstadoViajeM6);
      expect(screen.getByRole("alert")).toHaveTextContent(/no pudimos actualizar el estado del viaje/i);
      expect(screen.queryByRole("list", { name: /progreso del viaje/i })).not.toBeInTheDocument();
      expect(screen.getAllByRole("button")).toEqual([
        screen.getByRole("button", { name: /actualizar estado/i }),
      ]);
    },
  );

  function enviarCalificacion(comentario?: string) {
    fireEvent.click(screen.getByRole("radio", { name: /4 estrellas/i }));
    if (comentario !== undefined) {
      fireEvent.change(screen.getByLabelText(/comentario opcional/i), { target: { value: comentario } });
    }
    const boton = screen.getByRole("button", { name: /enviar calificación/i });
    fireEvent.submit(boton.closest("form")!);
    return boton;
  }

  const respuestaCalificacion = {
    id: uid(9002),
    id_viaje: tripId,
    id_conductor: uid(1),
    id_cliente: uid(501),
    puntaje_cli: 4,
    fecha: "2026-12-02T12:00:00Z",
  };

  it("califica con los IDs del detalle autorizado y evita el doble envío", async () => {
    const { obtener, actualizar } = await abrir("COMPLETED");
    obtener.mockResolvedValue({ datos: viajeM6({ state: "COMPLETED", clientId: uid(502) }) });
    const respuesta = { ...respuestaCalificacion, id_cliente: uid(502), comentario_cli: "Puntual" };
    let confirmar!: (valor: typeof respuesta) => void;
    const guardar = vi.spyOn(apiM3, "calificarCliente").mockReturnValue(
      new Promise((resolve) => { confirmar = resolve; }),
    );

    const boton = enviarCalificacion(" Puntual ");
    expect(boton).toBeDisabled();
    fireEvent.submit(boton.closest("form")!);
    await waitFor(() => expect(guardar).toHaveBeenCalledTimes(1));
    expect(obtener).toHaveBeenCalledWith(tripId, credencial);
    expect(guardar).toHaveBeenCalledWith(uid(1), {
      id_viaje: tripId, id_cliente: uid(502), puntaje_cli: 4, comentario_cli: "Puntual",
    }, { token: expect.any(String) });
    confirmar(respuesta);

    expect(await screen.findByText(/gracias por calificar/i)).toBeInTheDocument();
    expect(actualizar).not.toHaveBeenCalled();
  });

  it("acepta la confirmación de M3 aunque los UUID difieran solo en mayúsculas", async () => {
    const clienteHex = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee";
    const { obtener } = await abrir("COMPLETED");
    obtener.mockResolvedValue({ datos: viajeM6({ state: "COMPLETED", clientId: clienteHex }) });
    vi.spyOn(apiM3, "calificarCliente").mockResolvedValue({
      ...respuestaCalificacion, id_cliente: clienteHex.toUpperCase(),
    });

    enviarCalificacion();

    expect(await screen.findByText(/gracias por calificar/i)).toBeInTheDocument();
  });

  it("no guarda un comentario de solo espacios", async () => {
    const { obtener } = await abrir("COMPLETED");
    obtener.mockResolvedValue({ datos: viajeM6({ state: "COMPLETED", clientId: uid(501) }) });
    const guardar = vi.spyOn(apiM3, "calificarCliente").mockResolvedValue(respuestaCalificacion);

    enviarCalificacion("   ");

    await waitFor(() => expect(guardar).toHaveBeenCalledTimes(1));
    expect(guardar.mock.calls[0][1]).toMatchObject({ comentario_cli: undefined });
  });

  it("[T923] rechaza la calificación sin datos sin llamar a M3", async () => {
    const { cargarPagina } = await abrir("COMPLETED");
    const pagina = await cargarPagina();
    const componente = pagina.props.children[1];
    const guardar = vi.spyOn(apiM3, "calificarCliente");

    await expect(
      componente.props.calificarClienteReal(null),
    ).resolves.toMatchObject({
      ok: false,
      conflicto: false,
      error: { modulo: "M3", status: 400, codigo: "DATOS_INVALIDOS" },
    });
    expect(guardar).not.toHaveBeenCalled();
  });

  it("[T923] acepta la confirmación de M3 con comentario_cli null si no se envió comentario", async () => {
    const { cargarPagina } = await abrir("COMPLETED");
    const pagina = await cargarPagina();
    const componente = pagina.props.children[1];
    const guardar = vi.spyOn(apiM3, "calificarCliente").mockResolvedValue({
      ...respuestaCalificacion,
      comentario_cli: null,
    });

    await expect(
      componente.props.calificarClienteReal({ puntaje_cli: 4 }),
    ).resolves.toEqual({ ok: true });
    expect(guardar).toHaveBeenCalledWith(
      uid(1),
      { id_viaje: tripId, id_cliente: uid(501), puntaje_cli: 4, comentario_cli: undefined },
      { token: expect.any(String) },
    );
  });

  it.each([
    ["sesión", /sesión venció/i],
    ["oferta", /oferta aceptada autorizada/i],
    ["conductor", /no corresponde/i],
    ["solicitud", /no corresponde/i],
    ["viaje distinto", /no corresponde/i],
    ["activo", /confirme el viaje como completado/i],
    ["cancelado", /confirme el viaje como completado/i],
    ["M6", /el servicio no disponible/i],
  ])("impide calificar si falla la verificación de %s", async (caso, mensaje) => {
    const { obtener } = await abrir("COMPLETED");
    const guardar = vi.spyOn(apiM3, "calificarCliente");
    switch (caso) {
      case "sesión": simularCookie(null); break;
      case "oferta": vi.mocked(aceptacionM5Module.verificarOfertaAceptadaM5).mockResolvedValue(null); break;
      case "conductor": obtener.mockResolvedValue({ datos: viajeM6({ state: "COMPLETED", driverId: uid(9) }) }); break;
      case "solicitud": obtener.mockResolvedValue({ datos: viajeM6({ state: "COMPLETED", requestId: uid(9) }) }); break;
      case "viaje distinto": obtener.mockResolvedValue({ datos: viajeM6({ state: "COMPLETED", id: uid(9) }) }); break;
      case "activo": obtener.mockResolvedValue({ datos: viajeM6() }); break;
      case "cancelado": obtener.mockResolvedValue({ datos: viajeM6({ state: "CANCELLED" }) }); break;
      case "M6": obtener.mockRejectedValue(new Error("M6 no disponible")); break;
    }
    enviarCalificacion();
    expect(await screen.findByText(mensaje)).toBeInTheDocument();
    expect(guardar).not.toHaveBeenCalled();
  });

  it("permite reenviar los mismos datos después de una confirmación incierta", async () => {
    await abrir("COMPLETED");
    const guardar = vi.spyOn(apiM3, "calificarCliente")
      .mockResolvedValueOnce({ ...respuestaCalificacion, id_cliente: uid(9) })
      .mockResolvedValueOnce(respuestaCalificacion);
    enviarCalificacion();
    expect(await screen.findByText(/el servicio devolvió una calificación inconsistente/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /enviar calificación/i }));
    expect(await screen.findByText(/gracias por calificar/i)).toBeInTheDocument();
    expect(guardar).toHaveBeenCalledTimes(2);
    expect(guardar.mock.calls[1]).toEqual(guardar.mock.calls[0]);
  });

  it("atribuye a M6 el ErrorApi de autorización antes de calificar", async () => {
    const { cargarPagina } = await abrir("COMPLETED");
    const pagina = await cargarPagina();
    const componente = pagina.props.children[1];
    vi.mocked(credencialM6Module.obtenerCredencialM6).mockImplementation(() => {
      throw new apiM3.ErrorApi(403, "Detalle interno", "FORBIDDEN");
    });
    await expect(componente.props.calificarClienteReal({ puntaje_cli: 4 })).resolves.toMatchObject({
      ok: false, error: { modulo: "M6", status: 403, codigo: "FORBIDDEN" },
    });
  });

  it("muestra el conflicto de M3 y bloquea otro envío", async () => {
    await abrir("COMPLETED");
    const guardar = vi.spyOn(apiM3, "calificarCliente")
      .mockRejectedValue(new apiM3.ErrorApi(409, "Duplicada", "CALIFICACION_DUPLICADA"));
    const boton = enviarCalificacion();
    expect(await screen.findByText(/ya tiene una calificación distinta/i)).toBeInTheDocument();
    expect(boton).toBeDisabled();
    fireEvent.submit(boton.closest("form")!);
    expect(guardar).toHaveBeenCalledTimes(1);
  });

  it("registra llegada una vez y muestra el estado confirmado", async () => {
    await abrir("PENDING_ARRIVAL");
    const llegada = vi.spyOn(apiM6Module, "registrarLlegada").mockResolvedValue({
      datos: viajeM6({ state: "DRIVER_ARRIVED" }),
    });
    const boton = screen.getByRole("button", { name: /registrar llegada/i });
    fireEvent.click(boton);
    fireEvent.click(boton);
    expect(await screen.findByLabelText(/código QR del pasajero/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /iniciar viaje/i })).toBeDisabled();
    expect(screen.queryByText(/esperando que M6 confirme/i)).not.toBeInTheDocument();
    expect(llegada).toHaveBeenCalledExactlyOnceWith(tripId, version);
  });

  it("inicia el viaje con el token QR y M6 confirma IN_PROGRESS", async () => {
    const { pagina } = await abrir("DRIVER_ARRIVED");
    const iniciar = vi.spyOn(apiM6Module, "iniciarViaje").mockResolvedValue({
      datos: viajeM6({ state: "IN_PROGRESS" }),
      etag: '"8"',
    });

    const resultado = await accionesDelViaje(pagina).iniciarViajeReal("qr-token");

    expect(resultado).toEqual({ ok: true, estado: "IN_PROGRESS" });
    expect(iniciar).toHaveBeenCalledWith(
      tripId,
      { verificationToken: "qr-token" },
      version,
    );
  });

  it("el formulario de QR inicia el viaje y muestra finalizar", async () => {
    await abrir("DRIVER_ARRIVED");
    const iniciar = vi.spyOn(apiM6Module, "iniciarViaje").mockResolvedValue({
      datos: viajeM6({ state: "IN_PROGRESS" }),
      etag: '"8"',
    });

    fireEvent.change(screen.getByLabelText(/código QR del pasajero/i), {
      target: { value: "qr-token" },
    });
    fireEvent.click(screen.getByRole("button", { name: /iniciar viaje/i }));

    expect(
      await screen.findByRole("button", { name: /finalizar viaje/i })
    ).toBeInTheDocument();
    expect(iniciar).toHaveBeenCalledWith(
      tripId,
      { verificationToken: "qr-token" },
      version,
    );
  });

  it("sin QR finaliza desde PENDING_ARRIVAL encadenando llegada, inicio y cierre", async () => {
    vi.stubEnv("M6_INICIO_SIN_QR", "true");
    const { pagina } = await abrir("PENDING_ARRIVAL");

    expect(
      screen.queryByLabelText(/código QR del pasajero/i),
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /finalizar viaje/i }),
    ).toBeInTheDocument();

    const llegada = vi.spyOn(apiM6Module, "registrarLlegada").mockResolvedValue({
      datos: viajeM6({ state: "DRIVER_ARRIVED" }),
      etag: '"2"',
    });
    const inicio = vi.spyOn(apiM6Module, "iniciarViaje").mockResolvedValue({
      datos: viajeM6({ state: "IN_PROGRESS" }),
      etag: '"3"',
    });
    const completar = vi.spyOn(apiM6Module, "completarViaje").mockResolvedValue({
      datos: viajeM6({ state: "COMPLETED" }),
      etag: '"4"',
    });

    const resultado = await accionesDelViaje(pagina).completarViajeReal({
      latitud: -31.7333,
      longitud: -60.5297,
    });

    expect(resultado).toMatchObject({ ok: true, estado: "COMPLETED" });
    expect(llegada).toHaveBeenCalledWith(tripId, version);
    expect(inicio).toHaveBeenCalledWith(
      tripId,
      { verificationToken: expect.any(String) },
      { ...credencial, ifMatch: '"2"' },
    );
    expect(completar).toHaveBeenCalledWith(
      tripId,
      { distanceKm: expect.any(Number) },
      { ...credencial, ifMatch: '"3"' },
    );
  });

  it("sin QR muestra finalizar directamente desde DRIVER_ARRIVED", async () => {
    vi.stubEnv("M6_INICIO_SIN_QR", "true");
    await abrir("DRIVER_ARRIVED");

    expect(
      screen.queryByLabelText(/código QR del pasajero/i),
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /finalizar viaje/i }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /iniciar viaje/i }),
    ).not.toBeInTheDocument();
  });

  it.each([
    [{ driverId: uid(99) }, /no corresponde/i],
    [{ requestId: uid(99) }, /no corresponde/i],
    [{ state: "IN_PROGRESS" as const }, /no permite/i],
  ])("bloquea una acción si el detalle actual cambió: %j", async (cambio, mensaje) => {
    const { obtener, actualizar } = await abrir("PENDING_ARRIVAL");
    obtener.mockResolvedValue({ datos: viajeM6({ state: "PENDING_ARRIVAL", ...cambio }) });
    const llegada = vi.spyOn(apiM6Module, "registrarLlegada");
    fireEvent.click(screen.getByRole("button", { name: /registrar llegada/i }));
    expect(await screen.findByRole("alert")).toHaveTextContent(mensaje);
    expect(llegada).not.toHaveBeenCalled();
    expect(actualizar).not.toHaveBeenCalled();
  });

  it("cancela con un motivo del conductor y libera la disponibilidad en M3", async () => {
    const { actualizar } = await abrir("DRIVER_ARRIVED");
    const cancelar = vi.spyOn(apiM6Module, "cancelarViaje").mockResolvedValue({
      datos: viajeM6({ state: "CANCELLED" }),
    });
    const boton = screen.getByRole("button", { name: /cancelar viaje/i });
    expect(boton).toBeDisabled();
    fireEvent.change(screen.getByLabelText(/motivo de cancelación/i), { target: { value: "VEHICLE_PROBLEM" } });
    fireEvent.click(boton);
    expect(await screen.findByRole("button", { name: /volver a solicitudes/i })).toBeEnabled();
    expect(await screen.findByRole("alert")).toHaveTextContent(/viaje finalizado/i);
    expect(cancelar).toHaveBeenCalledExactlyOnceWith(tripId, { reason: "VEHICLE_PROBLEM" }, version);
    expect(actualizar).toHaveBeenCalledWith(
      uid(1),
      { estado: "DISPONIBLE" },
      { token: expect.any(String) },
    );
  });

  it("no libera M3 si M6 todavía tiene otro viaje activo", async () => {
    const { pagina, listar, actualizar } = await abrir("IN_PROGRESS");
    listar.mockResolvedValue({
      datos: {
        items: [{ id: uid(9999), state: "IN_PROGRESS" }],
        page: 1,
        pageSize: 100,
        total: 1,
      },
    });
    vi.spyOn(apiM6Module, "completarViaje").mockResolvedValue({
      datos: viajeM6({ state: "COMPLETED" }),
    });

    const resultado = await accionesDelViaje(pagina).completarViajeReal({
      latitud: -31.7333,
      longitud: -60.5297,
    });

    expect(resultado).toMatchObject({
      ok: true,
      estado: "COMPLETED",
      disponibilidad: { liberado: false },
    });
    expect(actualizar).not.toHaveBeenCalled();
  });

  it.each(["MOTIVO_FUERA_DE_LISTA", "CLIENT_NO_SHOW"])(
    "rechaza el motivo %s desde PENDING_ARRIVAL sin llamar a M6", async (motivo) => {
      const { pagina } = await abrir("PENDING_ARRIVAL");
      const cancelar = vi.spyOn(apiM6Module, "cancelarViaje");
      const completar = vi.spyOn(apiM6Module, "completarViaje");

      const resultado = await accionesDelViaje(pagina).cancelarViajeReal(motivo);

      expect(resultado).toMatchObject({
        ok: false,
        mensaje: expect.stringMatching(/motivo válido para cancelar/i),
        error: { status: 400, codigo: "MOTIVO_INVALIDO" },
      });
      expect(cancelar).not.toHaveBeenCalled();
      expect(completar).not.toHaveBeenCalled();
    },
  );

  it.each<[string, unknown]>([
    ["NaN", { latitud: Number.NaN, longitud: 0 }],
    ["latitud fuera de rango", { latitud: 91, longitud: 0 }],
    ["longitud fuera de rango", { latitud: 0, longitud: 181 }],
    ["string", { latitud: "1", longitud: 0 }],
  ])("rechaza coordenadas %s en la finalización sin llamar a M6", async (_caso, coordenadas) => {
    const { pagina } = await abrir("IN_PROGRESS");
    const completar = vi.spyOn(apiM6Module, "completarViaje");

    const resultado = await accionesDelViaje(pagina).completarViajeReal(
      coordenadas as UbicacionConductorRequest,
    );

    expect(resultado).toMatchObject({
      ok: false,
      mensaje: expect.stringMatching(/ubicación válida del dispositivo/i),
      error: { codigo: "UBICACION_NO_DISPONIBLE" },
    });
    expect(completar).not.toHaveBeenCalled();
  });

  it("no vuelve a registrar la llegada si M6 ya está en DRIVER_ARRIVED", async () => {
    const { pagina, obtener } = await abrir("DRIVER_ARRIVED");
    const llegada = vi.spyOn(apiM6Module, "registrarLlegada");

    const resultado = await accionesDelViaje(pagina).registrarLlegada();

    expect(resultado).toEqual({ ok: true, estado: "DRIVER_ARRIVED" });
    expect(llegada).not.toHaveBeenCalled();
    expect(obtener).toHaveBeenCalledWith(tripId, credencial);
  });

  it("solo ofrece CLIENT_NO_SHOW si M6 ya registró la llegada", async () => {
    const pendiente = await abrir("PENDING_ARRIVAL");
    expect(
      screen.queryByRole("option", { name: /pasajero no se presentó/i }),
    ).not.toBeInTheDocument();
    pendiente.vista.unmount();

    await abrir("DRIVER_ARRIVED");
    expect(
      screen.getByRole("option", { name: /pasajero no se presentó/i }),
    ).toBeInTheDocument();
  });

  it("no llega a M6 si la oferta aceptada no se verifica en una acción", async () => {
    const { pagina, obtener } = await abrir("PENDING_ARRIVAL");
    vi.mocked(aceptacionM5Module.verificarOfertaAceptadaM5).mockResolvedValue(null);
    const llegada = vi.spyOn(apiM6Module, "registrarLlegada");

    const resultado = await accionesDelViaje(pagina).registrarLlegada();

    expect(resultado).toMatchObject({
      ok: false,
      mensaje: expect.stringMatching(/no existe una oferta aceptada autorizada/i),
      error: { modulo: "M5", codigo: "OFERTA_NO_VERIFICADA" },
    });
    expect(obtener).not.toHaveBeenCalled();
    expect(llegada).not.toHaveBeenCalled();
  });

  it.each(["confirmado", "inconsistente", "error", "sin ubicación", "ubicación inválida"])(
    "procesa la finalización con resultado %s", async (caso) => {
      const { actualizar, obtener } = await abrir("IN_PROGRESS");
      vi.stubGlobal("navigator", Object.create(navigator, {
        geolocation: {
          value: {
            getCurrentPosition: (ok: PositionCallback, error: PositionErrorCallback) => {
              if (caso === "sin ubicación") {
                error({ code: 1, message: "Permiso denegado" } as GeolocationPositionError);
                return;
              }
              const latitude = caso === "ubicación inválida" ? 91 : -27.45;
              ok({ coords: { latitude, longitude: -58.98 } } as GeolocationPosition);
            },
          },
        },
      }));
      const completar = vi.spyOn(apiM6Module, "completarViaje");
      if (caso === "error") completar.mockRejectedValue(new Error("M6 no disponible"));
      else completar.mockResolvedValue({ datos: viajeM6({
        state: "COMPLETED", requestId: caso === "inconsistente" ? uid(99) : uid(201),
      }) });

      expect(screen.queryByRole("button", { name: /cancelar viaje/i })).not.toBeInTheDocument();
      fireEvent.click(screen.getByRole("button", { name: /finalizar viaje/i }));
      const alerta = await screen.findByRole("alert");
      if (caso === "sin ubicación") {
        expect(alerta).toHaveTextContent(/no se pudo obtener la ubicación/i);
        expect(completar).not.toHaveBeenCalled();
      } else if (caso === "ubicación inválida") {
        expect(alerta).toHaveTextContent(/se necesita una ubicación válida del dispositivo/i);
        expect(completar).not.toHaveBeenCalled();
        expect(screen.getByRole("button", { name: /finalizar viaje/i })).toBeEnabled();
      } else {
        expect(completar).toHaveBeenCalledExactlyOnceWith(
          tripId,
          { distanceKm: expect.any(Number) },
          version,
        );
        const [, datosFinalizacion] = completar.mock.calls[0]!;
        expect(datosFinalizacion.distanceKm).toBeGreaterThanOrEqual(0.1);
        if (caso === "confirmado") {
          expect(screen.getByRole("heading", { name: /calificá al cliente/i })).toBeInTheDocument();
          expect(alerta).toHaveTextContent(/viaje finalizado/i);
          expect(actualizar).toHaveBeenCalledWith(
            uid(1),
            { estado: "DISPONIBLE" },
            { token: expect.any(String) },
          );
          expect(alerta).toHaveTextContent(/viaje finalizado/i);
        } else {
          expect(screen.getByRole("button", { name: /finalizar viaje/i })).toBeDisabled();
          expect(alerta).toHaveTextContent(caso === "error" ? /el servicio no disponible/i : /inconsistente/i);
          obtener.mockRejectedValueOnce(new apiM6Module.ErrorM6(403, "Detalle interno", {
            codigo: "FORBIDDEN",
          }));
          fireEvent.click(screen.getByRole("button", { name: /actualizar estado/i }));
          expect(await screen.findByText(/no tenés autorización/i)).toBeInTheDocument();
          expect(screen.getByRole("button", { name: /finalizar viaje/i })).toBeDisabled();

          obtener.mockResolvedValueOnce({ datos: viajeM6({ state: "COMPLETED" }) });
          fireEvent.click(screen.getByRole("button", { name: /actualizar estado/i }));
          await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("Completado"));
          expect(screen.getByRole("alert")).toHaveTextContent(/viaje finalizado/i);
          expect(refreshMock).not.toHaveBeenCalled();
          expect(completar).toHaveBeenCalledTimes(1);
        }
      }
      if (caso !== "confirmado") {
        expect(actualizar).not.toHaveBeenCalled();
      }
    },
  );
});
