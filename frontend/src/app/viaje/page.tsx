import React from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { normalizarError, mensajeErrorIntegracion } from "../../lib/errorIntegracion";
import {
  ErrorApi,
  obtenerEstado,
  obtenerUbicacion,
  calificarCliente as calificarClienteM3,
} from "../../lib/api";
import { NOMBRE_COOKIE_SESION } from "../../lib/sesion";
import { verificarSesion } from "../../lib/sesion-verificada";
import {
  buscarViajePorSolicitud,
  ErrorM6,
  cancelarViaje,
  completarViaje,
  obtenerViaje,
  registrarLlegada,
  type ViajeM6,
  type EstadoViajeM6,
  type ResultadoM6,
} from "../../lib/api.m6";
import { ErrorM5 } from "../../lib/api.m5";
import { esEstadoViajeM6, motivosCancelacionConductor, puedeCancelarViajeM6 } from "../../lib/accionesViaje";
import { esUuid, mismoUuid } from "../../lib/ids";
import { obtenerCredencialM6 } from "../../lib/credencialM6";
import { verificarOfertaAceptadaM5 } from "../../lib/aceptacionM5";
import {
  MOCK_ESTADOS_CONDUCTOR,
  MOCK_OFERTA_FALLO_M3,
  MOCK_SOLICITUDES,
  MOCK_UBICACION,
  MOCK_VIAJES,
} from "../../mocks/conductor.mock";
import { ViajeEnCurso, type ViajeDetalle, type ResultadoLiberacionConductor } from "../../components/ViajeEnCurso";
import type {
  DatosCalificacionCliente,
  ResultadoCalificacionCliente,
  EstadoConductorRequest,
  UbicacionConductor,
} from "../../lib/tipos";

export const dynamic = "force-dynamic";

function usaMocks(): boolean {
  return process.env.USE_MOCK === "true";
}

function viajeDesdeM6(viaje: ViajeM6, idConductor: string): ViajeDetalle {
  return {
    id: viaje.requestId,
    id_viaje: viaje.id,
    id_solicitud: viaje.requestId,
    id_cliente: viaje.clientId,
    id_conductor: idConductor,
    estado: "OCUPADO",
    estado_m6: viaje.state,
    origen: viaje.originAddress,
    destino: viaje.destinationAddress,
  };
}

async function finalizarViajeMock(
  _cambios?: EstadoConductorRequest,
): Promise<void> {
  MOCK_ESTADOS_CONDUCTOR.DISPONIBLE = {
    ...MOCK_ESTADOS_CONDUCTOR.DISPONIBLE,
    actualizado: new Date().toISOString(),
  };
}

function exigirViajeCompletado(
  confirmacion: ViajeM6 | null,
): void {
  if (confirmacion?.state !== "COMPLETED") {
    throw new ErrorApi(
      409,
      "La calificación requiere que M6 confirme el viaje como completado.",
      "VIAJE_NO_CONFIRMADO",
    );
  }
}
function correspondeAlViaje(
  viaje: ViajeM6 | null | undefined,
  solicitudId: string,
  conductorId: string,
): viaje is ViajeM6 {
  return !!viaje &&
    mismoUuid(viaje.requestId, solicitudId) &&
    mismoUuid(viaje.driverId, conductorId);
}

async function verificarOfertaParaViaje(ofertaId: string, conductorId: string) {
  try {
    return await verificarOfertaAceptadaM5(ofertaId, conductorId);
  } catch (error) {
    if (error instanceof ErrorM5) throw error;
    const fallo = normalizarError(error, "M5");
    throw new ErrorM5(fallo.status ?? 0, fallo.mensaje, {
      codigo: fallo.codigo ?? undefined,
      reintentarEnSegundos: fallo.reintentarEnSegundos ?? undefined,
    });
  }
}

async function autorizarAccionViaje(ofertaId: string, tripId: string) {
  const token = (await cookies()).get(NOMBRE_COOKIE_SESION)?.value;
  const sesion = await verificarSesion(token);

  if (!token || !sesion) {
    throw new ErrorApi(401, "La sesión venció. Volvé a iniciar sesión.", "SESION_REQUERIDA");
  }

  const aceptada = await verificarOfertaParaViaje(
    ofertaId,
    sesion.idConductor,
  );

  if (
    !aceptada ||
    !mismoUuid(aceptada.oferta_id, ofertaId) ||
    !mismoUuid(aceptada.id_conductor, sesion.idConductor)
  ) {
    throw new ErrorApi(
      403,
      "No existe una oferta aceptada autorizada.",
      "OFERTA_NO_VERIFICADA",
    );
  }

  let credencial;
  let actual;
  try {
    credencial = obtenerCredencialM6(sesion);
    actual = await obtenerViaje(tripId, credencial);
  } catch (error) {
    if (error instanceof ErrorM6) throw error;
    if (error instanceof ErrorApi) {
      throw new ErrorM6(error.status, error.message, {
        codigo: error.codigo, reintentarEnSegundos: error.reintentarEnSegundos,
      });
    }
    throw new ErrorM6(0, "No se pudo consultar el viaje.");
  }

  if (
    !correspondeAlViaje(actual.datos, aceptada.solicitud_id, sesion.idConductor) ||
    !mismoUuid(actual.datos.id, tripId)
  ) {
    throw new ErrorApi(
      403,
      "El viaje no corresponde al conductor autenticado.",
      "VIAJE_NO_AUTORIZADO",
    );
  }

  return { actual, credencial, token, idConductor: sesion.idConductor };
}

async function consultarEstadoViajeAction(ofertaId: string, tripId: string) {
  "use server";

  try {
    const { actual } = await autorizarAccionViaje(ofertaId, tripId);
    if (!esEstadoViajeM6(actual.datos.state)) {
      throw new ErrorM6(502, "Estado de viaje inválido.", { codigo: "RESPUESTA_INCONSISTENTE" });
    }
    return { ok: true, estado: actual.datos.state } as const;
  } catch (error) {
    const fallo = normalizarError(error, "M6");
    return { ok: false, mensaje: fallo.mensaje, error: fallo } as const;
  }
}

async function ejecutarAccionViaje(
  ofertaId: string,
  tripId: string,
  accion: "llegada" | "cancelar" | "finalizar",
  motivo?: string,
  idempotencyKey?: string,
) {
  try {
    const { actual, credencial, token, idConductor } = await autorizarAccionViaje(ofertaId, tripId);
    const viaje = actual.datos;
    const opciones = { ...credencial, ifMatch: actual.etag, idempotencyKey };

    if (accion === "llegada" && viaje.state === "DRIVER_ARRIVED") {
      return { ok: true, estado: viaje.state } as const;
    }

    const permiteAccion = accion === "llegada"
      ? viaje.state === "PENDING_ARRIVAL"
      : accion === "cancelar"
        ? puedeCancelarViajeM6(viaje.state)
        : viaje.state === "IN_PROGRESS";
    if (!permiteAccion) {
      throw new ErrorApi(409, "El estado actual de M6 no permite esta acción.", "TRANSICION_INVALIDA");
    }

    let estadoEsperado: EstadoViajeM6;
    let resultado: ResultadoM6<ViajeM6>;
    switch (accion) {
      case "llegada":
        estadoEsperado = "DRIVER_ARRIVED";
        resultado = await registrarLlegada(tripId, opciones);
        break;
      case "cancelar":
        if (!motivosCancelacionConductor.some(({ valor }) => valor === motivo) ||
          !motivo || (motivo === "CLIENT_NO_SHOW" && viaje.state !== "DRIVER_ARRIVED")) {
          throw new ErrorApi(400, "Elegí un motivo de cancelación válido para el viaje.", "MOTIVO_INVALIDO");
        }
        estadoEsperado = "CANCELLED";
        resultado = await cancelarViaje(tripId, { reason: motivo }, opciones);
        break;
      case "finalizar": {
        // #163.5: la coordenada final sale de la última ubicación que M3
        // conoce del conductor, no del navegador.
        const ubicacion = await obtenerUbicacion(idConductor, { token }).catch((error: unknown) => {
          const fallo = normalizarError(error, "M3");
          throw new ErrorApi(
            fallo.status ?? 0,
            "No se pudo consultar la ubicación en M3.",
            "UBICACION_NO_DISPONIBLE",
            fallo.reintentarEnSegundos ?? undefined,
          );
        });
        const { latitud, longitud } = ubicacion ?? {};
        if (
          !mismoUuid(ubicacion?.id_conductor, idConductor) ||
          typeof latitud !== "number" || !Number.isFinite(latitud) || Math.abs(latitud) > 90 ||
          typeof longitud !== "number" || !Number.isFinite(longitud) || Math.abs(longitud) > 180
        ) {
          throw new ErrorApi(409, "Se necesita una ubicación válida en M3 para finalizar el viaje.", "UBICACION_NO_DISPONIBLE");
        }
        estadoEsperado = "COMPLETED";
        resultado = await completarViaje(tripId, {
          finalLatitude: latitud,
          finalLongitude: longitud,
        }, opciones);
        break;
      }
    }

    if (
      !correspondeAlViaje(resultado.datos, viaje.requestId, viaje.driverId) ||
      !mismoUuid(resultado.datos.id, tripId) ||
      resultado.datos.state !== estadoEsperado
    ) {
      throw new ErrorApi(502, "M6 devolvió una confirmación inconsistente. Verificá el estado del viaje.", "TRANSICION_NO_CONFIRMADA");
    }

    return { ok: true, estado: estadoEsperado } as const;
  } catch (error) {
    const fallo = normalizarError(error, "M6");
    return { ok: false, mensaje: fallo.mensaje, error: fallo } as const;
  }
}

async function registrarLlegadaAction(
  ofertaId: string,
  tripId: string,
  idempotencyKey: string,
) {
  "use server";
  return ejecutarAccionViaje(ofertaId, tripId, "llegada", undefined, idempotencyKey);
}

async function cancelarViajeAction(
  ofertaId: string,
  tripId: string,
  motivo: string,
  idempotencyKey: string,
) {
  "use server";
  return ejecutarAccionViaje(ofertaId, tripId, "cancelar", motivo, idempotencyKey);
}

async function completarViajeAction(
  ofertaId: string,
  tripId: string,
  idempotencyKey: string,
) {
  "use server";
  return ejecutarAccionViaje(ofertaId, tripId, "finalizar", undefined, idempotencyKey);
}

async function liberarConductorAction(
  ofertaId: string,
  tripId: string,
): Promise<ResultadoLiberacionConductor> {
  "use server";

  try {
    const { actual, idConductor, token } = await autorizarAccionViaje(ofertaId, tripId);
    if (actual.datos.state !== "COMPLETED" && actual.datos.state !== "CANCELLED") {
      throw new ErrorM6(409, "El viaje todavía no está cerrado.", { codigo: "VIAJE_NO_CERRADO" });
    }

    const estado = await obtenerEstado(idConductor, { token });
    if (!mismoUuid(estado?.id_conductor, idConductor)) {
      throw new ErrorApi(502, "M3 devolvió un conductor distinto.", "RESPUESTA_INCONSISTENTE");
    }
    if (estado.estado === "DISPONIBLE") return { ok: true };
    if (estado.estado === "OCUPADO") {
      // El estado público de M3 no identifica el viaje activo.
      throw new ErrorApi(409, "M3 aún informa OCUPADO.", "LIBERACION_NO_VERIFICABLE");
    }
    throw new ErrorApi(409, "El estado del conductor no permite esta transición.", "ESTADO_NO_LIBERABLE");
  } catch (error) {
    return { ok: false, error: normalizarError(error, "M3") };
  }
}

async function finalizarViajeDemoAction(
  cambios?: EstadoConductorRequest,
): Promise<void> {
  "use server";

  if (usaMocks()) await finalizarViajeMock(cambios);
}

async function calificarClienteDemoAction(): Promise<void> {
  "use server";
}

async function calificarClienteAction(
  ofertaId: string,
  tripId: string,
  datos: DatosCalificacionCliente | null,
): Promise<ResultadoCalificacionCliente> {
  "use server";

  try {
    const { actual, token } = await autorizarAccionViaje(ofertaId, tripId);
    const viaje = actual.datos;
    exigirViajeCompletado(viaje);

    if (!datos) {
      throw new ErrorApi(400, "Elegí un puntaje para calificar el viaje.", "DATOS_INVALIDOS");
    }

    // Solo se copian los campos editables. M3 valida sus tipos y el límite del comentario.
    const respuesta = await calificarClienteM3(viaje.driverId, {
      id_viaje: viaje.id,
      id_cliente: viaje.clientId,
      puntaje_cli: datos.puntaje_cli,
      comentario_cli: datos.comentario_cli,
    }, { token });

    if (
      !mismoUuid(respuesta?.id_viaje, viaje.id) ||
      !mismoUuid(respuesta.id_cliente, viaje.clientId) ||
      !mismoUuid(respuesta.id_conductor, viaje.driverId) ||
      respuesta.puntaje_cli !== datos.puntaje_cli ||
      (respuesta.comentario_cli ?? undefined) !== datos.comentario_cli
    ) {
      throw new ErrorApi(502, "M3 devolvió una calificación inconsistente. Podés reenviar la misma calificación.", "CALIFICACION_NO_CONFIRMADA");
    }
    return { ok: true };
  } catch (error) {
    const fallo = normalizarError(error, error instanceof ErrorM6 ? "M6" : "M3");
    const conflicto = error instanceof ErrorApi && error.status === 409 &&
      error.codigo === "CALIFICACION_DUPLICADA";
    return {
      ok: false,
      conflicto,
      mensaje: fallo.mensaje,
      error: fallo,
    };
  }
}

export default async function Page({
  searchParams,
}: {
  searchParams?: Promise<{ oferta?: string | string[] }>;
} = {}) {
  const parametros = await searchParams;
  const oferta = Array.isArray(parametros?.oferta)
    ? parametros.oferta[0]
    : parametros?.oferta;
  let viaje: ViajeDetalle | null = null;
  let ubicacion: UbicacionConductor | null | undefined;
  let error: string | null = null;
  let etapaDemo: keyof typeof MOCK_VIAJES | undefined;

  if (usaMocks()) {
    const solicitudAceptada = oferta
      ? MOCK_SOLICITUDES.find(
          (s) => s.oferta_id === oferta && (s.estado === "ACEPTADO" || s.oferta_id === MOCK_OFERTA_FALLO_M3),
        )
      : MOCK_SOLICITUDES.find((s) => s.estado === "ACEPTADO");
    const viajeMock = solicitudAceptada?.oferta_id === MOCK_OFERTA_FALLO_M3 && solicitudAceptada.id_viaje
      ? { ...MOCK_VIAJES.aceptado, id_viaje: solicitudAceptada.id_viaje }
      : solicitudAceptada
      ? Object.values(MOCK_VIAJES).find(
          (mock) =>
            mock.etapa === "aceptado" &&
            mock.oferta_id === solicitudAceptada.oferta_id &&
            mock.id_viaje === solicitudAceptada.id_viaje,
        )
      : undefined;
    if (solicitudAceptada && viajeMock) {
      viaje = {
        ...solicitudAceptada,
        id_viaje: viajeMock.id_viaje,
        id_cliente: viajeMock.id_cliente,
        estado: "ACEPTADO",
        respuesta: "ACEPTADO",
        pasajero: "Laura Gómez",
        origen: "Av. San Martín 1540",
        destino: "Maipú 850",
        tarifa: "4.250",
      };
      etapaDemo = viajeMock.etapa;
      ubicacion = MOCK_UBICACION;
    }
  } else {
    const token = (await cookies()).get(NOMBRE_COOKIE_SESION)?.value;
    const sesion = await verificarSesion(token);

    if (!token || !sesion) {
      redirect("/login");
    }

    try {
      // La oferta es solo el selector que llega por URL. No se toma como
      // prueba de aceptación: M3 no registra la respuesta de la oferta y el
      // navegador puede modificar el query. La aceptación debe verificarse
      // server-side contra el conductor autenticado (T002/M5).
      if (!oferta) {
        error =
          "No se puede mostrar el viaje real: falta la oferta aceptada verificable. Abrí el viaje desde la oferta aceptada.";
      } else if (!esUuid(oferta)) {
        // #163.9: el parámetro no se usa para armar rutas si no es un UUID.
        error =
          "No se puede mostrar el viaje real: la oferta no es un identificador válido.";
      } else {
        const aceptada = await verificarOfertaParaViaje(
          oferta,
          sesion.idConductor,
        );

        if (!aceptada) {
          error =
            "No se puede mostrar el viaje real: no existe una oferta aceptada verificable para el conductor autenticado.";
        } else if (
          !mismoUuid(aceptada.oferta_id, oferta) ||
          !mismoUuid(aceptada.id_conductor, sesion.idConductor)
        ) {
          error =
            "No se puede mostrar el viaje real: la aceptación verificada no corresponde a la oferta solicitada y al conductor autenticado.";
        } else {
          const credencial = obtenerCredencialM6(sesion);
          const correlacion = await buscarViajePorSolicitud(
            aceptada.solicitud_id,
            sesion.idConductor,
            credencial,
          ) ?? await buscarViajePorSolicitud(aceptada.solicitud_id, sesion.idConductor, credencial, [
            "COMPLETED", "CANCELLED",
          ]);

          if (!correlacion || !correspondeAlViaje(
            correlacion.datos, aceptada.solicitud_id, sesion.idConductor,
          )) {
            error =
              "No se puede mostrar el viaje real: no existe una correlación autorizada y exacta entre la solicitud aceptada y un viaje de M6.";
          } else {
            viaje = viajeDesdeM6(correlacion.datos, sesion.idConductor);
          }
        }
      }
    } catch (err: unknown) {
      error = `No se puede mostrar el viaje real: ${mensajeErrorIntegracion(normalizarError(err, "M6"))}`;
    }
  }

  const viajeReal = !usaMocks() && oferta && viaje?.id_viaje ? { oferta, id: viaje.id_viaje } : null;

  return (
    <main style={{ padding: "2rem", fontFamily: "sans-serif" }}>
      <header style={{ marginBottom: "2rem" }}>
        <h1 style={{ fontSize: "1.75rem", fontWeight: "bold" }}>
          Viaje en curso
        </h1>
        <p style={{ color: "#666" }}>
          {usaMocks()
            ? "Recorrido simulado de llegada, inicio y cierre del viaje"
            : "El viaje real requiere una asignación M6 correlacionada"}
        </p>
      </header>
      <ViajeEnCurso
        viaje={viaje}
        error={error}
        ubicacion={ubicacion}
        finalizarViaje={usaMocks() ? finalizarViajeDemoAction : undefined}
        key={viaje?.id_viaje}
        consultarEstadoReal={viajeReal
          ? consultarEstadoViajeAction.bind(null, viajeReal.oferta, viajeReal.id)
          : undefined}
        registrarLlegada={viajeReal
          ? registrarLlegadaAction.bind(null, viajeReal.oferta, viajeReal.id)
          : undefined}
        cancelarViajeReal={viajeReal
          ? cancelarViajeAction.bind(null, viajeReal.oferta, viajeReal.id)
          : undefined}
        liberarConductorReal={viajeReal
          ? liberarConductorAction.bind(null, viajeReal.oferta, viajeReal.id)
          : undefined}
        completarViajeReal={viajeReal
          ? completarViajeAction.bind(null, viajeReal.oferta, viajeReal.id)
          : undefined}
        calificarCliente={usaMocks() ? calificarClienteDemoAction : undefined}
        calificarClienteReal={viajeReal
          ? calificarClienteAction.bind(null, viajeReal.oferta, viajeReal.id)
          : undefined}
        modoSimulado={usaMocks()}
        etapaInicial={etapaDemo}
      />
    </main>
  );
}
