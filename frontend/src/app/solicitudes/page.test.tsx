import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Children, type ReactElement, type ReactNode } from "react";
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import Page from "./page";
import * as apiModule from "../../lib/api";
import * as apiM5Module from "../../lib/api.m5";
import * as credencialM5Module from "../../lib/credencialM5";
import * as aceptacionM5Module from "../../lib/aceptacionM5";
import {
  MOCK_M3_RESPUESTAS,
  MOCK_M5_RESPUESTAS,
} from "../../mocks/conductor.mock";
import { uid } from "../../mocks/ids.mock";
import { verificarSesionDePrueba } from "../../mocks/sesionVerificada.mock";
import type {
  RespuestaOfertaRequest,
  ResultadoResponderOferta,
  Solicitud,
} from "../../lib/tipos";

const TOKEN_M5 = "token-m5-de-prueba";

const { pushMock, redirectMock, getCookieMock, cookiesMock } = vi.hoisted(() => ({
  pushMock: vi.fn(),
  redirectMock: vi.fn(),
  getCookieMock: vi.fn(),
  cookiesMock: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: pushMock, refresh: vi.fn() }),
  redirect: redirectMock,
}));

vi.mock("next/headers", () => ({
  cookies: cookiesMock,
}));

const { verificarSesionMock } = vi.hoisted(() => ({
  verificarSesionMock: vi.fn(),
}));

vi.mock("../../lib/sesion-verificada", () => ({
  verificarSesion: verificarSesionMock,
}));

function crearToken(payload: Record<string, unknown>): string {
  const parte = (objeto: unknown) =>
    Buffer.from(JSON.stringify(objeto)).toString("base64url");
  return `${parte({ alg: "none", typ: "JWT" })}.${parte(payload)}.firma`;
}

function simularSesion(): void {
  const token = crearToken({
    id_conductor: uid(1),
    exp: Math.floor(Date.now() / 1000) + 300,
  });
  getCookieMock.mockImplementation((nombre: string) =>
    nombre === "sesion_m3" ? { name: nombre, value: token } : undefined,
  );
  cookiesMock.mockResolvedValue({ get: getCookieMock });
  verificarSesionMock.mockImplementation(verificarSesionDePrueba);
}

/** Oferta M3 3.0.1; el cast desaparece cuando T010 actualiza `Solicitud`. */
function ofertaPendiente(): Solicitud {
  return {
    oferta_id: uid(341),
    solicitud_id: uid(401),
    id_conductor: uid(1),
    tipo_vehiculo: "AUTO",
    origen_latitud: -34.6037,
    origen_longitud: -58.3816,
    destino_latitud: -34.6083,
    destino_longitud: -58.3712,
    estado: "PENDIENTE",
    vence_en: new Date(Date.now() + 60_000).toISOString(),
  } as unknown as Solicitud;
}

interface ServidoresStub {
  responderOferta: ReturnType<typeof vi.fn>;
  actualizarEstado: ReturnType<typeof vi.fn>;
  obtenerCredencialM5: ReturnType<typeof vi.fn>;
  orden: string[];
  liberarM5: () => void;
}

function simularServidores(
  opciones: {
    m5?: "ok" | "error";
    m3?: "ok" | "error";
    demorarM5?: boolean;
  } = {},
): ServidoresStub {
  const orden: string[] = [];
  let liberar: () => void = () => undefined;
  const m5Listo = new Promise<void>((resolve) => {
    liberar = resolve;
  });

  const responderOferta = vi
    .spyOn(apiM5Module, "responderOferta")
    .mockImplementation(async () => {
      orden.push("m5");
      if (opciones.demorarM5) await m5Listo;
      if (opciones.m5 === "error") {
        throw new apiModule.ErrorApi(
          MOCK_M5_RESPUESTAS.errores[503].status,
          MOCK_M5_RESPUESTAS.errores[503].mensaje,
          MOCK_M5_RESPUESTAS.errores[503].codigo,
        );
      }
      return { repetida: false };
    });

  const actualizarEstado = vi
    .spyOn(apiModule, "actualizarEstado")
    .mockImplementation(async () => {
      orden.push("m3");
      if (opciones.m3 === "error") {
        throw new apiModule.ErrorApi(
          MOCK_M3_RESPUESTAS.error409.status,
          MOCK_M3_RESPUESTAS.error409.mensaje,
          MOCK_M3_RESPUESTAS.error409.codigo,
        );
      }
      return {
        ...MOCK_M3_RESPUESTAS.estado.datos,
        estado: "OCUPADO" as const,
      };
    });

  const obtenerCredencialM5 = vi
    .spyOn(credencialM5Module, "obtenerCredencialM5")
    .mockResolvedValue({ token: TOKEN_M5 });

  vi.spyOn(apiModule, "listarSolicitudes").mockResolvedValue([
    ofertaPendiente(),
  ]);
  vi.spyOn(apiM5Module, "listarOfertasPendientesM5").mockResolvedValue([
    {
      oferta_id: uid(341),
      solicitud_id: uid(401),
      conductor_id: uid(1),
      respondida_en: null,
    },
  ]);

  return {
    responderOferta,
    actualizarEstado,
    obtenerCredencialM5,
    orden,
    liberarM5: () => liberar(),
  };
}

async function itemDeLaOferta() {
  return await screen.findByRole("listitem", {
    name: new RegExp(`solicitud ${uid(341).slice(-8)}`, "i"),
  });
}

interface PropsListado {
  responder: (
    ofertaId: string,
    cuerpo: RespuestaOfertaRequest,
  ) => Promise<ResultadoResponderOferta>;
  reintentarActualizacion: (
    ofertaId: string,
    solicitudId: string,
  ) => Promise<ResultadoResponderOferta>;
}

function obtenerPropsListado(
  pagina: ReactElement<{ children?: ReactNode }>,
): PropsListado {
  const listado = Children.toArray(pagina.props.children)[1] as ReactElement<
    PropsListado
  >;
  return listado.props;
}

function obtenerAccionResponder(
  pagina: ReactElement<{ children?: ReactNode }>,
): PropsListado["responder"] {
  return obtenerPropsListado(pagina).responder;
}

function obtenerAccionReintentar(
  pagina: ReactElement<{ children?: ReactNode }>,
): PropsListado["reintentarActualizacion"] {
  return obtenerPropsListado(pagina).reintentarActualizacion;
}

describe("Página de solicitudes", () => {
  const originalUseMock = process.env.USE_MOCK;
  const originalGate = process.env.M5_RESPUESTA_HABILITADA;

  beforeEach(() => {
    process.env.USE_MOCK = "false";
    // La mayoría de los tests ejercitan el camino posterior al gate de #163.11.
    process.env.M5_RESPUESTA_HABILITADA = "true";
    simularSesion();
    vi.clearAllMocks();
    redirectMock.mockReset();
  });

  afterEach(() => {
    sessionStorage.clear();
    if (originalUseMock === undefined) {
      delete process.env.USE_MOCK;
    } else {
      process.env.USE_MOCK = originalUseMock;
    }
    if (originalGate === undefined) {
      delete process.env.M5_RESPUESTA_HABILITADA;
    } else {
      process.env.M5_RESPUESTA_HABILITADA = originalGate;
    }
    vi.unstubAllGlobals();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("en modo demo muestra solo las ofertas que se pueden aceptar", async () => {
    process.env.USE_MOCK = "true";

    render(await Page());

    expect(screen.getAllByRole("listitem")).toHaveLength(2);
    expect(await itemDeLaOferta()).toBeInTheDocument();
    expect(within(await itemDeLaOferta()).getByText("PENDIENTE")).toBeInTheDocument();
    expect(screen.queryByText("ACEPTADO")).not.toBeInTheDocument();
    expect(screen.queryByText("RECHAZADO")).not.toBeInTheDocument();
    expect(screen.queryByText("VENCIDA")).not.toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "cambiá tu estado" }),
    ).toHaveAttribute("href", "/estado");
  });

  it("en modo demo responde sin resolver la credencial ni contactar M5 o M3", async () => {
    process.env.USE_MOCK = "true";
    const servidores = simularServidores();

    render(await Page());
    fireEvent.click(within(await itemDeLaOferta()).getByRole("button", { name: /aceptar/i }));

    await waitFor(() =>
      expect(pushMock).toHaveBeenCalledWith(`/viaje?oferta=${uid(341)}`),
    );
    expect(servidores.obtenerCredencialM5).not.toHaveBeenCalled();
    expect(servidores.responderOferta).not.toHaveBeenCalled();
    expect(servidores.actualizarEstado).not.toHaveBeenCalled();
  });

  it("en demo muestra el fallo parcial de M3 y permite reintentar sin contactar servicios", async () => {
    process.env.USE_MOCK = "true";
    const servidores = simularServidores();
    render(await Page());

    const oferta = within(screen.getByRole("listitem", { name: /solicitud 00000344/i }));
    await act(async () => { fireEvent.click(oferta.getByRole("button", { name: /aceptar/i })); });
    expect(oferta.getByText("ACEPTADO")).toBeInTheDocument();
    expect(oferta.getByRole("alert")).toHaveTextContent(/estado todavía no se actualizó/i);
    expect(pushMock).not.toHaveBeenCalled();

    await act(async () => { fireEvent.click(oferta.getByRole("button", { name: /reintentar actualización/i })); });
    expect(pushMock).toHaveBeenCalledWith(`/viaje?oferta=${uid(344)}`);
    expect(oferta.queryByRole("alert")).not.toBeInTheDocument();
    expect(servidores.obtenerCredencialM5).not.toHaveBeenCalled();
    expect(servidores.responderOferta).not.toHaveBeenCalled();
    expect(servidores.actualizarEstado).not.toHaveBeenCalled();
  });

  it("en modo demo mantiene el reintento simulado sin M5 ni M3", async () => {
    process.env.USE_MOCK = "true";
    const servidores = simularServidores();
    const pagina = await Page();
    const reintentar = obtenerAccionReintentar(pagina);

    const resultado = await reintentar(uid(341), uid(401));

    expect(resultado).toEqual(
      expect.objectContaining({ estado: "OCUPADO", error_estado: null }),
    );
    expect(servidores.obtenerCredencialM5).not.toHaveBeenCalled();
    expect(servidores.responderOferta).not.toHaveBeenCalled();
    expect(servidores.actualizarEstado).not.toHaveBeenCalled();
  });

  it("no contacta M5 ni M3 sin la credencial autorizada de T002", async () => {
    const servidores = simularServidores();
    servidores.obtenerCredencialM5.mockImplementation(() => {
      throw new apiModule.ErrorApi(
        501,
        "La respuesta en M5 sigue pendiente de autorización (T002).",
        "M5_NO_CONECTADO",
      );
    });

    render(await Page());
    fireEvent.click(screen.getByRole("button", { name: /aceptar/i }));

    expect(await screen.findByRole("alert")).toHaveTextContent(/servicio de ofertas/i);
    expect(servidores.responderOferta).not.toHaveBeenCalled();
    expect(servidores.actualizarEstado).not.toHaveBeenCalled();
    expect(screen.queryByText("OCUPADO")).not.toBeInTheDocument();
  });

  it("oculta las ofertas de M3 que M5 ya no considera pendientes", async () => {
    simularServidores();
    vi.mocked(apiM5Module.listarOfertasPendientesM5).mockResolvedValue([]);

    render(await Page());

    expect(screen.getByText(/no hay ofertas/i)).toBeInTheDocument();
    expect(
      screen.queryByRole("listitem", { name: /solicitud 00000341/i }),
    ).not.toBeInTheDocument();
  });

  it("confirma la aceptación en M5 antes de pasar a OCUPADO en M3", async () => {
    const servidores = simularServidores();

    render(await Page());
    await itemDeLaOferta();

    fireEvent.click(screen.getByRole("button", { name: /aceptar/i }));

    await waitFor(() => expect(servidores.responderOferta).toHaveBeenCalledTimes(1));
    expect(servidores.responderOferta).toHaveBeenCalledWith(
      {
        solicitud_id: uid(401),
        oferta_id: uid(341),
        conductor_id: uid(1),
        respuesta: "aceptado",
      },
      { token: TOKEN_M5 },
    );
    expect(servidores.actualizarEstado).toHaveBeenCalledWith(
      uid(1),
      expect.objectContaining({ estado: "OCUPADO" }),
      expect.objectContaining({ token: expect.any(String) }),
    );
    expect(servidores.orden).toEqual(["m5", "m3"]);
    expect(await itemDeLaOferta()).toHaveTextContent("OCUPADO");
  });

  it("[T928] ignora un conductor_id ajeno del cuerpo y responde con el de la sesión", async () => {
    const servidores = simularServidores();
    const responder = obtenerAccionResponder(await Page());

    const resultado = await responder(uid(341), {
      oferta_id: uid(341),
      solicitud_id: uid(401),
      id_conductor: uid(999),
      respuesta: "aceptado",
    });

    expect(servidores.responderOferta).toHaveBeenCalledTimes(1);
    expect(servidores.responderOferta).toHaveBeenCalledWith(
      {
        solicitud_id: uid(401),
        oferta_id: uid(341),
        conductor_id: uid(1),
        respuesta: "aceptado",
      },
      { token: TOKEN_M5 },
    );
    expect(servidores.actualizarEstado).toHaveBeenCalledWith(
      uid(1),
      expect.objectContaining({ estado: "OCUPADO" }),
      expect.objectContaining({ token: expect.any(String) }),
    );
    expect(resultado).toMatchObject({
      id_conductor: uid(1),
      estado: "OCUPADO",
    });
  });

  it("bloquea un doble envío mientras M5 todavía no confirma", async () => {
    const servidores = simularServidores({ demorarM5: true });

    render(await Page());
    const item = await itemDeLaOferta();
    const aceptar = within(item).getByRole("button", { name: /aceptar/i });
    const rechazar = within(item).getByRole("button", { name: /rechazar/i });

    fireEvent.click(aceptar);
    await waitFor(() => expect(aceptar).toBeDisabled());
    expect(rechazar).toBeDisabled();

    fireEvent.click(aceptar);
    fireEvent.click(rechazar);
    expect(servidores.responderOferta).toHaveBeenCalledTimes(1);

    servidores.liberarM5();

    await waitFor(() => expect(servidores.actualizarEstado).toHaveBeenCalledTimes(1));
    expect(servidores.responderOferta).toHaveBeenCalledTimes(1);
  });

  it("no pasa a OCUPADO si M5 falla al confirmar la aceptación", async () => {
    const servidores = simularServidores({ m5: "error" });

    render(await Page());
    fireEvent.click(screen.getByRole("button", { name: /aceptar/i }));

    expect(
      await screen.findByRole("alert"),
    ).toHaveTextContent(/el servicio no disponible/i);
    expect(servidores.responderOferta).toHaveBeenCalledTimes(1);
    expect(servidores.actualizarEstado).not.toHaveBeenCalled();
    expect(screen.queryByText("OCUPADO")).not.toBeInTheDocument();
  });

  it.each([
    ["aceptar", "aceptación", "aceptada", "ACEPTADO"],
    ["rechazar", "rechazo", "rechazada", "RECHAZADO"],
  ] as const)("recupera la decisión de %s sin volver a responder", async (boton, etiqueta, filtro, estado) => {
    const servidores = simularServidores({ m5: "error" });
    const consultarM5 = vi.spyOn(apiM5Module, "consultarRespuestaOfertaM5")
      .mockRejectedValueOnce(new apiM5Module.ErrorM5(403, "Detalle interno"))
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({
        oferta_id: uid(341), solicitud_id: uid(401), conductor_id: uid(1), estado: filtro,
      });
    render(await Page());
    const aceptar = screen.getByRole("button", { name: /aceptar/i });
    const rechazar = screen.getByRole("button", { name: /rechazar/i });
    fireEvent.click(boton === "aceptar" ? aceptar : rechazar);
    const consultar = await screen.findByRole("button", { name: `Consultar ${etiqueta}` });

    fireEvent.click(consultar);
    expect(await screen.findByText(/no tenés autorización/i)).toBeInTheDocument();
    expect(aceptar).toBeDisabled();
    expect(rechazar).toBeDisabled();
    fireEvent.click(consultar);
    expect(await screen.findByText(/todavía no está confirmada/i)).toBeInTheDocument();
    expect(aceptar).toBeDisabled();
    expect(rechazar).toBeDisabled();
    fireEvent.click(consultar);
    expect(await screen.findByText(estado)).toBeInTheDocument();
    expect(consultarM5).toHaveBeenLastCalledWith(uid(341), uid(1), { token: TOKEN_M5 }, filtro);
    expect(servidores.responderOferta).toHaveBeenCalledTimes(1);
    expect(servidores.actualizarEstado).not.toHaveBeenCalled();
  });

  it("conserva la decisión incierta y el vencimiento al renderizar y recargar", async () => {
    const servidores = simularServidores({ m5: "error" });
    servidores.responderOferta.mockRejectedValue(new apiM5Module.ErrorM5(503, "Detalle interno", {
      reintentarEnSegundos: 60,
    }));
    vi.useFakeTimers();
    try {
      const pagina = await Page();
      const vista = render(pagina);
      await act(async () => { fireEvent.click(screen.getByRole("button", { name: /rechazar/i })); });
      const consulta = () => screen.getByRole("button", { name: /consultar rechazo/i });
      expect(consulta()).toBeDisabled();
      const mensaje = screen.getByRole("alert").textContent?.split("a partir de las ")[1];

      await act(async () => { await vi.advanceTimersByTimeAsync(30_000); });
      vista.rerender(await Page());
      expect(consulta()).toBeDisabled();
      expect(screen.getByRole("alert").textContent?.split("a partir de las ")[1]).toBe(mensaje);
      vista.unmount();

      render(await Page());
      expect(consulta()).toBeDisabled();
      expect(screen.getByRole("alert").textContent?.split("a partir de las ")[1]).toBe(mensaje);
      await act(async () => { await vi.advanceTimersByTimeAsync(30_000); });
      expect(consulta()).toBeEnabled();
      expect(screen.getByRole("button", { name: /aceptar/i })).toBeDisabled();
      expect(screen.getByRole("button", { name: /rechazar/i })).toBeDisabled();
      expect(servidores.responderOferta).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });


  it("el Retry-After de M3 deshabilita el reintento contra M3 hasta que pase", async () => {
    const servidores = simularServidores();
    servidores.actualizarEstado.mockRejectedValue(new apiModule.ErrorApi(
      429, "Detalle interno", "TOO_MANY_REQUESTS", 60,
    ));
    render(await Page());
    fireEvent.click(screen.getByRole("button", { name: /aceptar/i }));
    expect(await screen.findByText(/aplica a la próxima operación/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /reintentar actualización/i })).toBeDisabled();
    expect(servidores.actualizarEstado).toHaveBeenCalledTimes(1);
  });

  it("descarta el plazo absoluto anterior y conserva el rechazo pendiente", async () => {
    const servidores = simularServidores();
    sessionStorage.setItem(`oferta-pendiente:${uid(1)}:${uid(341)}`, JSON.stringify({
      decisionIncierta: "rechazado",
      reintentarDesde: Date.now() + 86_400_000,
    }));
    render(await Page());
    expect(await screen.findByRole("button", { name: /consultar rechazo/i })).toBeEnabled();
    expect(screen.getByRole("button", { name: /aceptar/i })).toBeDisabled();
    expect(screen.getByRole("button", { name: /rechazar/i })).toBeDisabled();
    expect(servidores.responderOferta).not.toHaveBeenCalled();
  });

  it("respeta la espera indicada por M5 antes de volver a responder", async () => {
    const servidores = simularServidores();
    servidores.responderOferta.mockRejectedValue(new apiM5Module.ErrorM5(429, "interno", {
      codigo: "TOO_MANY_REQUESTS",
      reintentarEnSegundos: 60,
    }));
    render(await Page());
    const aceptar = screen.getByRole("button", { name: /aceptar/i });
    fireEvent.click(aceptar);
    expect(await screen.findByRole("alert")).toHaveTextContent(/volver a intentar a partir de/i);
    expect(aceptar).toBeDisabled();
    fireEvent.click(aceptar);
    expect(servidores.responderOferta).toHaveBeenCalledTimes(1);
    expect(servidores.actualizarEstado).not.toHaveBeenCalled();
  });

  it("una aceptación repetida confirmada por M5 igual sincroniza OCUPADO en M3 (el PATCH es idempotente)", async () => {
    const servidores = simularServidores();
    servidores.responderOferta.mockResolvedValue({ repetida: true });
    render(await Page());
    fireEvent.click(screen.getByRole("button", { name: /aceptar/i }));
    expect(await screen.findByText("OCUPADO")).toBeInTheDocument();
    expect(servidores.actualizarEstado).toHaveBeenCalledTimes(1);
  });

  it.each(["ya_asignada", "solicitud_cancelada"])(
    "un 409 definitivo (%s) no deja la oferta bloqueada como decisión incierta",
    async (motivo) => {
      const servidores = simularServidores();
      servidores.responderOferta.mockRejectedValue(
        new apiM5Module.ErrorM5(409, "Conflicto", { motivo, origen: "documentado" }),
      );
      render(await Page());
      fireEvent.click(screen.getByRole("button", { name: /aceptar/i }));

      expect(await screen.findByRole("alert")).toHaveTextContent(/conflicto/i);
      expect(screen.queryByRole("button", { name: /consultar aceptación/i })).not.toBeInTheDocument();
    },
  );

  it("un 409 ya_aceptada al rechazar se trata como aceptación incierta", async () => {
    const servidores = simularServidores();
    servidores.responderOferta.mockRejectedValue(
      new apiM5Module.ErrorM5(409, "Conflicto", { motivo: "ya_aceptada", origen: "documentado" }),
    );
    render(await Page());
    fireEvent.click(screen.getByRole("button", { name: /rechazar/i }));

    expect(await screen.findByRole("button", { name: /consultar aceptación/i })).toBeInTheDocument();
  });

  it("un error de configuración de M5 (no salió ninguna petición) no bloquea la oferta", async () => {
    const servidores = simularServidores();
    servidores.responderOferta.mockRejectedValue(
      new apiM5Module.ErrorM5(0, "Falta configurar la URL de M5.", { codigo: "M5_NO_CONFIGURADO" }),
    );
    render(await Page());
    fireEvent.click(screen.getByRole("button", { name: /aceptar/i }));

    expect(await screen.findByRole("alert")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /consultar/i })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: /aceptar/i })).toBeEnabled();
  });

  it("distingue la asignación confirmada del estado M3 pendiente y ofrece reintentar contra M3", async () => {
    const servidores = simularServidores({ m3: "error" });

    render(await Page());
    fireEvent.click(screen.getByRole("button", { name: /aceptar/i }));

    expect(
      await screen.findByRole("alert"),
    ).toHaveTextContent(/asignación se confirmó.*todavía no se actualizó/i);

    const item = await itemDeLaOferta();
    expect(item).toHaveTextContent("ACEPTADO");
    expect(item).not.toHaveTextContent("OCUPADO");
    expect(pushMock).not.toHaveBeenCalled();
    expect(servidores.responderOferta).toHaveBeenCalledTimes(1);
    expect(servidores.actualizarEstado).toHaveBeenCalledTimes(1);

    expect(within(item).queryByRole("button", { name: /consultar aceptación/i })).not.toBeInTheDocument();
    expect(within(item).getByRole("button", { name: /reintentar actualización/i })).toBeEnabled();
  });

  function simularAceptacionM5(oferta: { oferta_id: string; solicitud_id: string; id_conductor: string } | null) {
    return vi.spyOn(aceptacionM5Module, "verificarOfertaAceptadaM5").mockResolvedValue(oferta);
  }

  const aceptada = () => ({ oferta_id: uid(341), solicitud_id: uid(401), id_conductor: uid(1) });

  it("reintenta contra M3: confirma la aceptación, pasa a OCUPADO y no escribe en M5", async () => {
    const servidores = simularServidores();
    const verificar = simularAceptacionM5(aceptada());
    const reintentar = obtenerAccionReintentar(await Page());

    const resultado = await reintentar(uid(341), uid(401));

    expect(verificar).toHaveBeenCalledWith(uid(341), uid(1));
    expect(servidores.actualizarEstado).toHaveBeenCalledWith(uid(1), { estado: "OCUPADO" }, { token: expect.any(String) });
    expect(servidores.responderOferta).not.toHaveBeenCalled();
    expect(resultado).toMatchObject({ oferta_id: uid(341), solicitud_id: uid(401), estado: "OCUPADO" });
    expect(resultado.error_estado ?? null).toBeNull();
  });

  it("si M3 sigue fallando devuelve ACEPTADO con el fallo normalizado", async () => {
    simularServidores({ m3: "error" });
    simularAceptacionM5(aceptada());
    const reintentar = obtenerAccionReintentar(await Page());

    const resultado = await reintentar(uid(341), uid(401));

    expect(JSON.parse(JSON.stringify(resultado))).toMatchObject({
      estado: "ACEPTADO",
      falloEstado: { modulo: "M3", status: 409 },
      error_estado: expect.stringMatching(/todavía no se actualizó/i),
    });
  });

  it("si M3 no confirma OCUPADO lo trata como respuesta inconsistente", async () => {
    const servidores = simularServidores();
    simularAceptacionM5(aceptada());
    servidores.actualizarEstado.mockResolvedValue({ ...MOCK_M3_RESPUESTAS.estado.datos, estado: "DISPONIBLE" });
    const reintentar = obtenerAccionReintentar(await Page());

    const resultado = await reintentar(uid(341), uid(401));

    expect(resultado).toMatchObject({ estado: "ACEPTADO", falloEstado: { codigo: "RESPUESTA_INCONSISTENTE" } });
  });

  it.each([
    ["no hay aceptación en M5", null],
    ["la aceptación es de otro conductor", { ...aceptada(), id_conductor: uid(2) }],
    ["la aceptación es de otra solicitud", { ...aceptada(), solicitud_id: uid(402) }],
  ])("no toca M3 si %s", async (_caso, oferta) => {
    const servidores = simularServidores();
    simularAceptacionM5(oferta);
    const reintentar = obtenerAccionReintentar(await Page());

    const resultado = await reintentar(uid(341), uid(401));

    expect(servidores.actualizarEstado).not.toHaveBeenCalled();
    expect(resultado).toMatchObject({ estado: "ACEPTADO", falloEstado: expect.objectContaining({ modulo: "M5" }) });
    expect(resultado.error_estado).not.toMatch(/confirmada por M5/i);
  });

  it("si no se puede verificar la aceptación en M5 no cambia el estado en M3", async () => {
    const servidores = simularServidores();
    vi.spyOn(aceptacionM5Module, "verificarOfertaAceptadaM5").mockRejectedValue(
      new apiM5Module.ErrorM5(503, "M5 no disponible", { origen: "documentado" }),
    );
    const reintentar = obtenerAccionReintentar(await Page());

    const resultado = await reintentar(uid(341), uid(401));

    expect(servidores.actualizarEstado).not.toHaveBeenCalled();
    expect(resultado).toMatchObject({ estado: "ACEPTADO", falloEstado: { modulo: "M5", status: 503 } });
  });

  it("valida la sesión antes de reintentar y no contacta M5 ni M3 si venció", async () => {
    const servidores = simularServidores();
    const pagina = await Page();
    const reintentar = obtenerAccionReintentar(pagina);

    const tokenVencido = crearToken({
      id_conductor: uid(1),
      exp: Math.floor(Date.now() / 1000) - 60,
    });
    getCookieMock.mockImplementation((nombre: string) =>
      nombre === "sesion_m3"
        ? { name: nombre, value: tokenVencido }
        : undefined,
    );
    redirectMock.mockImplementation(() => {
      throw new Error("REDIRECT");
    });

    await expect(reintentar(uid(341), uid(401))).rejects.toThrow("REDIRECT");
    expect(servidores.responderOferta).not.toHaveBeenCalled();
    expect(servidores.actualizarEstado).not.toHaveBeenCalled();
  });

  it("devuelve un resultado serializable si falla M3 después de confirmar M5", async () => {
    simularServidores({ m3: "error" });
    const pagina = await Page();
    const responder = obtenerAccionResponder(pagina);

    const resultado = await responder(uid(341), {
      oferta_id: uid(341),
      solicitud_id: uid(401),
      id_conductor: uid(1),
      respuesta: "aceptado",
    });

    expect(JSON.parse(JSON.stringify(resultado))).toEqual(
      expect.objectContaining({
        oferta_id: uid(341),
        estado: "ACEPTADO",
        falloEstado: expect.objectContaining({ modulo: "M3", status: 409 }),
        error_estado: expect.stringMatching(
          /asignación se confirmó.*conflicto/i,
        ),
      }),
    );
  });

  it("no actualiza M3 cuando M5 confirma un rechazo", async () => {
    const servidores = simularServidores();

    render(await Page());
    fireEvent.click(screen.getByRole("button", { name: /rechazar/i }));

    await waitFor(() => expect(servidores.responderOferta).toHaveBeenCalledTimes(1));
    expect(servidores.responderOferta).toHaveBeenCalledWith(
      expect.objectContaining({ respuesta: "rechazado" }),
      { token: TOKEN_M5 },
    );
    expect(servidores.actualizarEstado).not.toHaveBeenCalled();
    expect(await itemDeLaOferta()).toHaveTextContent("RECHAZADO");
  });

  it("no llega a M5 con una cookie cuya firma no se pudo verificar (#163.1)", async () => {
    const servidores = simularServidores();
    // Se obtiene la acción con una sesión válida y luego se simula que la
    // verificación criptográfica de la cookie devuelve null (token alg:none).
    const responder = obtenerAccionResponder(await Page());
    servidores.obtenerCredencialM5.mockClear();
    verificarSesionMock.mockResolvedValue(null);
    redirectMock.mockImplementation(() => {
      throw new Error("REDIRECT");
    });

    await expect(
      responder(uid(341), {
        oferta_id: uid(341),
        solicitud_id: uid(401),
        id_conductor: uid(1),
        respuesta: "aceptado",
      }),
    ).rejects.toThrow("REDIRECT");

    expect(servidores.obtenerCredencialM5).not.toHaveBeenCalled();
    expect(servidores.responderOferta).not.toHaveBeenCalled();
    expect(servidores.actualizarEstado).not.toHaveBeenCalled();
  });

  it("rechaza una oferta que no está pendiente para el conductor sin llamar a M5 (#163.2)", async () => {
    const servidores = simularServidores();
    vi.spyOn(apiModule, "listarSolicitudes").mockResolvedValue([
      { ...ofertaPendiente(), oferta_id: uid(999) },
    ]);
    const responder = obtenerAccionResponder(await Page());
    servidores.obtenerCredencialM5.mockClear();

    const resultado = await responder(uid(341), {
      oferta_id: uid(341),
      solicitud_id: uid(401),
      id_conductor: uid(1),
      respuesta: "aceptado",
    });

    expect(resultado).toMatchObject({
      fallo: { codigo: "OFERTA_NO_PERTENECE", status: 403 },
    });
    expect(servidores.obtenerCredencialM5).not.toHaveBeenCalled();
    expect(servidores.responderOferta).not.toHaveBeenCalled();
    expect(servidores.actualizarEstado).not.toHaveBeenCalled();
  });

  it("no escribe en M5 sin el gate explícito de #163.11", async () => {
    process.env.M5_RESPUESTA_HABILITADA = "false";
    const servidores = simularServidores();
    const responder = obtenerAccionResponder(await Page());
    servidores.obtenerCredencialM5.mockClear();

    const resultado = await responder(uid(341), {
      oferta_id: uid(341),
      solicitud_id: uid(401),
      id_conductor: uid(1),
      respuesta: "aceptado",
    });

    expect(resultado).toMatchObject({
      fallo: { codigo: "M5_NO_CONECTADO", status: 503 },
    });
    expect(servidores.obtenerCredencialM5).not.toHaveBeenCalled();
    expect(servidores.responderOferta).not.toHaveBeenCalled();
  });
});
