import React from "react";
import { randomUUID } from "node:crypto";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { normalizarError, mensajeErrorIntegracion } from "../../lib/errorIntegracion";
import {
  ErrorApi,
  actualizarEstado,
  calificarCliente as calificarClienteM3,
  listarSolicitudes,
  obtenerEstado,
} from "../../lib/api";
import { NOMBRE_COOKIE_SESION, leerSesion } from "../../lib/sesion";
import {
  buscarViajePorSolicitud,
  ErrorM6,
  cancelarViaje,
  completarViaje,
  obtenerViaje,
  iniciarViaje,
  listarViajes,
  registrarLlegada,
  type ViajeM6,
  type EstadoViajeM6,
  type ResultadoM6,
} from "../../lib/api.m6";
import { ErrorM5 } from "../../lib/api.m5";
import { esEstadoViajeM6, motivosCancelacionConductor, puedeCancelarViajeM6 } from "../../lib/accionesViaje";
import { mismoUuid } from "../../lib/ids";
import { obtenerCredencialM6 } from "../../lib/credencialM6";
import {
  buscarOfertaAceptadaM5,
  verificarOfertaAceptadaM5,
  type OfertaAceptadaVerificada,
} from "../../lib/aceptacionM5";
import {
  MOCK_ESTADOS_CONDUCTOR,
  MOCK_OFERTA_FALLO_M3,
  MOCK_SOLICITUDES,
  MOCK_UBICACION,
  MOCK_VIAJES,
} from "../../mocks/conductor.mock";
import { ViajeEnCurso, type ViajeDetalle } from "../../components/ViajeEnCurso";
import type {
  DatosCalificacionCliente,
  ResultadoCalificacionCliente,
  EstadoConductorRequest,
  Solicitud,
  UbicacionConductor,
  UbicacionConductorRequest,
} from "../../lib/tipos";

export const dynamic = "force-dynamic";

function usaMocks(): boolean {
  return process.env.USE_MOCK === "true";
}

/**
 * Modo local/demo: el conductor finaliza sin escanear el QR. La app hace por
 * detrás la llegada, el inicio y el cierre contra M6. En producción debe quedar
 * apagado: el inicio real exige el token que valida M8.
 */
function inicioSinQrHabilitado(): boolean {
  return process.env.M6_INICIO_SIN_QR === "true";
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
/** Distancia aproximada en km entre dos coordenadas (Haversine). */
function distanciaKm(
  origenLat: number,
  origenLon: number,
  destinoLat: number,
  destinoLon: number,
): number {
  const rad = (valor: number) => (valor * Math.PI) / 180;
  const deltaLat = rad(destinoLat - origenLat);
  const deltaLon = rad(destinoLon - origenLon);
  const h =
    Math.sin(deltaLat / 2) ** 2 +
    Math.cos(rad(origenLat)) *
      Math.cos(rad(destinoLat)) *
      Math.sin(deltaLon / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.min(1, Math.sqrt(h)));
}

function correspondeAlViaje(
  viaje: ViajeM6 | null | undefined,
  solicitudId: string,
  conductorId: string,
): viaje is ViajeM6 {
  return !!viaje &&
    viaje.requestId === solicitudId &&
    viaje.driverId === conductorId;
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
  const sesion = leerSesion(token);

  if (!token || !sesion) {
    throw new ErrorApi(401, "La sesión venció. Volvé a iniciar sesión.", "SESION_REQUERIDA");
  }

  const aceptada = await verificarOfertaParaViaje(
    ofertaId,
    sesion.idConductor,
  );

  if (
    !aceptada ||
    aceptada.oferta_id !== ofertaId ||
    aceptada.id_conductor !== sesion.idConductor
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
    credencial = obtenerCredencialM6(token);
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
    actual.datos.id !== tripId
  ) {
    throw new ErrorApi(
      403,
      "El viaje no corresponde al conductor autenticado.",
      "VIAJE_NO_AUTORIZADO",
    );
  }

  return { actual, credencial, token };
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
  coordenadas?: UbicacionConductorRequest,
) {
  try {
    const { actual, credencial } = await autorizarAccionViaje(ofertaId, tripId);
    const viaje = actual.datos;
    const opciones = { ...credencial, ifMatch: actual.etag };

    if (accion === "llegada" && viaje.state === "DRIVER_ARRIVED") {
      return { ok: true, estado: viaje.state } as const;
    }

    const permiteAccion = accion === "llegada"
      ? viaje.state === "PENDING_ARRIVAL"
      : accion === "cancelar"
        ? puedeCancelarViajeM6(viaje.state)
        : inicioSinQrHabilitado()
          ? viaje.state === "PENDING_ARRIVAL" ||
            viaje.state === "DRIVER_ARRIVED" ||
            viaje.state === "IN_PROGRESS"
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
        const { latitud, longitud } = coordenadas ?? {};
        if (
          typeof latitud !== "number" || !Number.isFinite(latitud) || Math.abs(latitud) > 90 ||
          typeof longitud !== "number" || !Number.isFinite(longitud) || Math.abs(longitud) > 180
        ) {
          throw new ErrorApi(409, "Se necesita una ubicación válida del dispositivo para finalizar el viaje.", "UBICACION_NO_DISPONIBLE");
        }

        let viajeFinal = viaje;
        let opcionesFinal = opciones;

        if (inicioSinQrHabilitado()) {
          if (viajeFinal.state === "PENDING_ARRIVAL") {
            const llegada = await registrarLlegada(tripId, opcionesFinal);
            if (
              !correspondeAlViaje(llegada.datos, viaje.requestId, viaje.driverId) ||
              llegada.datos.id !== tripId ||
              llegada.datos.state !== "DRIVER_ARRIVED"
            ) {
              throw new ErrorApi(
                502,
                "M6 no confirmó la llegada del conductor.",
                "TRANSICION_NO_CONFIRMADA",
              );
            }
            viajeFinal = llegada.datos;
            opcionesFinal = { ...credencial, ifMatch: llegada.etag };
          }

          if (viajeFinal.state === "DRIVER_ARRIVED") {
            const token =
              process.env.M6_DEMO_QR_TOKEN?.trim() || randomUUID();
            const inicio = await iniciarViaje(
              tripId,
              { verificationToken: token },
              opcionesFinal,
            );
            if (
              !correspondeAlViaje(inicio.datos, viaje.requestId, viaje.driverId) ||
              inicio.datos.id !== tripId ||
              inicio.datos.state !== "IN_PROGRESS"
            ) {
              throw new ErrorApi(
                502,
                "M6 no confirmó el inicio del viaje.",
                "TRANSICION_NO_CONFIRMADA",
              );
            }
            viajeFinal = inicio.datos;
            opcionesFinal = { ...credencial, ifMatch: inicio.etag };
          }
        }

        if (viajeFinal.state !== "IN_PROGRESS") {
          throw new ErrorApi(
            409,
            "El estado actual de M6 no permite finalizar el viaje.",
            "TRANSICION_INVALIDA",
          );
        }

        const origenLat = viajeFinal.originLatitude;
        const origenLon = viajeFinal.originLongitude;
        if (
          typeof origenLat !== "number" ||
          !Number.isFinite(origenLat) ||
          typeof origenLon !== "number" ||
          !Number.isFinite(origenLon)
        ) {
          throw new ErrorApi(
            409,
            "M6 no informó el origen del viaje; no se puede calcular la distancia recorrida.",
            "ORIGEN_NO_DISPONIBLE",
          );
        }
        estadoEsperado = "COMPLETED";
        // La versión de M6 desplegada exige `distanceKm`. Se calcula desde el
        // origen del viaje hasta la ubicación final informada por el dispositivo.
        const recorridoKm = Math.max(
          0.1,
          Math.round(distanciaKm(origenLat, origenLon, latitud, longitud) * 100) / 100,
        );
        resultado = await completarViaje(
          tripId,
          { distanceKm: recorridoKm },
          opcionesFinal,
        );
        break;
      }
    }

    if (
      !correspondeAlViaje(resultado.datos, viaje.requestId, viaje.driverId) ||
      resultado.datos.id !== tripId ||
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

/**
 * Tras cerrar un viaje, libera al conductor en M3 solo si M6 no tiene otro
 * viaje activo para él. Así se evita pisar una asignación nueva.
 */
async function liberarDisponibilidadSiCorresponde(
  token: string,
  idConductor: string,
  credencial: { token: string; apiUrl?: string },
): Promise<{ liberado: boolean; motivo?: string }> {
  try {
    const activos = await listarViajes({
      ...credencial,
      estados: ["PENDING_ARRIVAL", "DRIVER_ARRIVED", "IN_PROGRESS"] as const,
      page: 1,
      pageSize: 100,
    });

    if (activos.datos.items.length > 0) {
      return {
        liberado: false,
        motivo: "todavía tenés otro viaje activo en M6",
      };
    }

    await actualizarEstado(idConductor, { estado: "DISPONIBLE" }, { token });
    return { liberado: true };
  } catch (error) {
    return {
      liberado: false,
      motivo: normalizarError(error, "M3").mensaje,
    };
  }
}

async function quedarDisponibleAction(): Promise<{
  liberado: boolean;
  motivo?: string;
}> {
  "use server";
  return liberarDisponibilidadTrasCierre();
}

async function liberarDisponibilidadTrasCierre(): Promise<{
  liberado: boolean;
  motivo?: string;
}> {
  const token = (await cookies()).get(NOMBRE_COOKIE_SESION)?.value;
  const sesion = leerSesion(token);
  if (!token || !sesion) {
    return { liberado: false, motivo: "la sesión venció" };
  }

  try {
    return await liberarDisponibilidadSiCorresponde(
      token,
      sesion.idConductor,
      obtenerCredencialM6(token),
    );
  } catch (error) {
    return {
      liberado: false,
      motivo: normalizarError(error, "M6").mensaje,
    };
  }
}

async function registrarLlegadaAction(ofertaId: string, tripId: string) {
  "use server";
  return ejecutarAccionViaje(ofertaId, tripId, "llegada");
}

/**
 * Inicia el viaje con el código QR/token que muestra el pasajero. M6 lo
 * valida contra M8 y recién entonces pasa a IN_PROGRESS. La app no inventa el
 * estado: si M6 no confirma, no se habilita la finalización.
 */
async function iniciarViajeAction(
  ofertaId: string,
  tripId: string,
  verificationToken: string,
) {
  "use server";
  try {
    const { actual, credencial } = await autorizarAccionViaje(ofertaId, tripId);
    const viaje = actual.datos;

    if (viaje.state !== "DRIVER_ARRIVED") {
      throw new ErrorApi(
        409,
        "El estado actual de M6 no permite iniciar el viaje.",
        "TRANSICION_INVALIDA",
      );
    }

    const token = verificationToken.trim();
    if (!token) {
      throw new ErrorApi(
        400,
        "Ingresá el código QR del pasajero.",
        "CODIGO_REQUERIDO",
      );
    }

    const resultado = await iniciarViaje(
      tripId,
      { verificationToken: token },
      { ...credencial, ifMatch: actual.etag },
    );

    if (
      !correspondeAlViaje(resultado.datos, viaje.requestId, viaje.driverId) ||
      resultado.datos.id !== tripId ||
      resultado.datos.state !== "IN_PROGRESS"
    ) {
      throw new ErrorApi(
        502,
        "M6 devolvió una confirmación inconsistente. Verificá el estado del viaje.",
        "TRANSICION_NO_CONFIRMADA",
      );
    }

    return { ok: true, estado: "IN_PROGRESS" } as const;
  } catch (error) {
    const fallo = normalizarError(error, "M6");
    return { ok: false, mensaje: fallo.mensaje, error: fallo } as const;
  }
}

async function cancelarViajeAction(ofertaId: string, tripId: string, motivo: string) {
  "use server";
  const resultado = await ejecutarAccionViaje(ofertaId, tripId, "cancelar", motivo);
  if (!resultado.ok || resultado.estado !== "CANCELLED") return resultado;
  return { ...resultado, disponibilidad: await liberarDisponibilidadTrasCierre() };
}

async function completarViajeAction(
  ofertaId: string,
  tripId: string,
  coordenadas: UbicacionConductorRequest,
) {
  "use server";
  const resultado = await ejecutarAccionViaje(
    ofertaId,
    tripId,
    "finalizar",
    undefined,
    coordenadas,
  );
  if (!resultado.ok || resultado.estado !== "COMPLETED") return resultado;
  return { ...resultado, disponibilidad: await liberarDisponibilidadTrasCierre() };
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
  let avisoM6: string | null = null;
  let estadoM3: string | null = null;
  let ofertaActiva = oferta;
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
    const sesion = leerSesion(token);

    if (!token || !sesion) {
      redirect("/login");
    }

    try {
      estadoM3 = (await obtenerEstado(sesion.idConductor, { token })).estado;
    } catch {
      // Si M3 no responde, la pantalla del viaje sigue funcionando.
    }

    try {
      // La oferta es solo el selector que llega por URL. Si no viene, se busca
      // la aceptación activa del conductor en M5. En ambos casos la aceptación
      // se verifica server-side: el query del navegador no es prueba de nada.
      if (!ofertaActiva) {
        try {
          const activa = await buscarOfertaAceptadaM5(sesion.idConductor);
          if (activa) ofertaActiva = activa.oferta_id;
        } catch (err: unknown) {
          error = `No se pudo consultar M5: ${mensajeErrorIntegracion(normalizarError(err, "M5"))}`;
        }
      }

      if (!error && !ofertaActiva) {
        error = "No hay un viaje aceptado en curso para este conductor.";
      }

      if (!error && ofertaActiva) {
        const aceptada = await verificarOfertaParaViaje(
          ofertaActiva,
          sesion.idConductor,
        );

        if (!aceptada) {
          error =
            "No se puede mostrar el viaje real: no existe una oferta aceptada verificable para el conductor autenticado.";
        } else if (
          aceptada.oferta_id !== ofertaActiva ||
          aceptada.id_conductor !== sesion.idConductor
        ) {
          error =
            "No se puede mostrar el viaje real: la aceptación verificada no corresponde a la oferta solicitada y al conductor autenticado.";
        } else {
          // M3 es la fuente de la oferta que el conductor aceptó. Se usa como
          // respaldo para mostrar el detalle del viaje cuando M6 todavía no
          // tiene la correlación (o no está disponible), sin inventar datos.
          let solicitud: Solicitud | null = null;
          try {
            const solicitudes = await listarSolicitudes(sesion.idConductor, { token });
            solicitud =
              solicitudes.find(
                (item) =>
                  item.oferta_id === aceptada.oferta_id &&
                  item.solicitud_id === aceptada.solicitud_id,
              ) ?? null;
          } catch {
            // El detalle de M6 puede seguir siendo suficiente; se intenta igual.
          }

          try {
            const credencial = obtenerCredencialM6(token);
            const correlacion = await buscarViajePorSolicitud(
              aceptada.solicitud_id,
              credencial,
            ) ?? await buscarViajePorSolicitud(aceptada.solicitud_id, credencial, [
              "COMPLETED", "CANCELLED",
            ]);

            if (correlacion && correspondeAlViaje(
              correlacion.datos, aceptada.solicitud_id, sesion.idConductor,
            )) {
              viaje = viajeDesdeM6(correlacion.datos, sesion.idConductor);
            } else {
              avisoM6 =
                "No se puede mostrar el viaje real: no existe una correlación autorizada y exacta entre la solicitud aceptada y un viaje de M6. Se muestran los datos de la oferta aceptada.";
            }
          } catch (err: unknown) {
            const fallo = normalizarError(err, "M6");
            if (err instanceof ErrorApi) {
              avisoM6 = `${fallo.mensaje} Se muestran los datos de la oferta aceptada.`;
            } else if (fallo.status === 401 || fallo.status === 403) {
              avisoM6 =
                "M6 no reconoce la sesión local. Se muestran los datos de la oferta aceptada.";
            } else {
              avisoM6 =
                `No se pudo consultar M6: ${mensajeErrorIntegracion(fallo)}. ` +
                "Se muestran los datos de la oferta aceptada.";
            }
          }

          if (!viaje && solicitud) {
            viaje = {
              id: solicitud.oferta_id,
              id_viaje: null,
              id_solicitud: solicitud.solicitud_id,
              id_conductor: sesion.idConductor,
              estado: "ACEPTADO",
              origen: `Origen (${solicitud.origen_latitud.toFixed(5)}, ${solicitud.origen_longitud.toFixed(5)})`,
              destino: `Destino (${solicitud.destino_latitud.toFixed(5)}, ${solicitud.destino_longitud.toFixed(5)})`,
            };
          }

          if (!viaje) {
            error =
              avisoM6 ??
              "No se pudo recuperar el detalle de la oferta aceptada ni desde M3 ni desde M6.";
          }
        }
      }
    } catch (err: unknown) {
      error = `No se puede mostrar el viaje real: ${mensajeErrorIntegracion(normalizarError(err, "M6"))}`;
    }
  }

  const viajeReal = !usaMocks() && ofertaActiva && viaje?.id_viaje
    ? { oferta: ofertaActiva, id: viaje.id_viaje }
    : null;

  return (
    <main style={{ padding: "2rem", fontFamily: "sans-serif" }}>
      <header style={{ marginBottom: "2rem" }}>
        <h1 style={{ fontSize: "1.75rem", fontWeight: "bold" }}>
          Viaje en curso
        </h1>
        <p style={{ color: "#666" }}>
          {usaMocks()
            ? "Recorrido simulado de llegada, inicio y cierre del viaje"
            : "Seguimiento del viaje"}
        </p>
      </header>
      <ViajeEnCurso
        viaje={viaje}
        error={error}
        avisoM6={avisoM6}
        estadoM3={estadoM3}
        inicioSinQr={inicioSinQrHabilitado()}
        quedarDisponibleReal={usaMocks() ? undefined : quedarDisponibleAction}
        ubicacion={ubicacion}
        finalizarViaje={usaMocks() ? finalizarViajeDemoAction : undefined}
        key={viaje?.id_viaje}
        consultarEstadoReal={viajeReal
          ? consultarEstadoViajeAction.bind(null, viajeReal.oferta, viajeReal.id)
          : undefined}
        registrarLlegada={viajeReal
          ? registrarLlegadaAction.bind(null, viajeReal.oferta, viajeReal.id)
          : undefined}
        iniciarViajeReal={viajeReal
          ? iniciarViajeAction.bind(null, viajeReal.oferta, viajeReal.id)
          : undefined}
        cancelarViajeReal={viajeReal
          ? cancelarViajeAction.bind(null, viajeReal.oferta, viajeReal.id)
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
