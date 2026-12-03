import React from "react";
import { randomUUID } from "node:crypto";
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
  iniciarViaje,
  registrarLlegada,
  type ViajeM6,
  type EstadoViajeM6,
  type ResultadoM6,
} from "../../lib/api.m6";
import { ErrorM5 } from "../../lib/api.m5";
import { esEstadoViajeM6, motivosCancelacionConductor, puedeCancelarViajeM6 } from "../../lib/accionesViaje";
import { esUuid, mismoUuid } from "../../lib/ids";
import { obtenerCredencialM6 } from "../../lib/credencialM6";
import {
  buscarOfertaAceptadaM5,
  verificarOfertaAceptadaM5,
} from "../../lib/aceptacionM5";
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

/**
 * Modo local/demo: el conductor finaliza sin escanear el QR. La app hace por
 * detrás la llegada, el inicio y el cierre contra M6. En producción debe quedar
 * apagado: el inicio real exige el token que valida M8.
 */
function inicioSinQrHabilitado(): boolean {
  return (
    process.env.M6_INICIO_SIN_QR === "true" &&
    (process.env.NODE_ENV !== "production" || process.env.PERMITIR_DEMO === "true")
  );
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
  accion: "llegada" | "iniciar" | "cancelar" | "finalizar",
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
      : accion === "iniciar"
      ? inicioSinQrHabilitado() && viaje.state === "DRIVER_ARRIVED"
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
      case "iniciar":
        estadoEsperado = "IN_PROGRESS";
        resultado = await iniciarViaje(
          tripId,
          { verificationToken: process.env.M6_DEMO_QR_TOKEN?.trim() || randomUUID() },
          opciones,
        );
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
          throw new ErrorApi(409, "Se necesita una ubicación válida para finalizar el viaje.", "UBICACION_NO_DISPONIBLE");
        }

        let viajeFinal = viaje;
        let opcionesFinal = opciones;
        const claveBase = idempotencyKey?.trim() || `m6:${tripId}:finalizar`;

        if (inicioSinQrHabilitado()) {
          if (viajeFinal.state === "PENDING_ARRIVAL") {
            const llegada = await registrarLlegada(tripId, {
              ...opcionesFinal,
              idempotencyKey: `${claveBase}:llegada`,
            });
            if (
              !correspondeAlViaje(llegada.datos, viaje.requestId, viaje.driverId) ||
              !mismoUuid(llegada.datos.id, tripId) ||
              llegada.datos.state !== "DRIVER_ARRIVED"
            ) {
              throw new ErrorApi(
                502,
                "No se pudo confirmar la llegada del conductor.",
                "TRANSICION_NO_CONFIRMADA",
              );
            }
            viajeFinal = llegada.datos;
            opcionesFinal = { ...credencial, ifMatch: llegada.etag, idempotencyKey: claveBase };
          }

          if (viajeFinal.state === "DRIVER_ARRIVED") {
            const tokenQr =
              process.env.M6_DEMO_QR_TOKEN?.trim() || randomUUID();
            const inicio = await iniciarViaje(
              tripId,
              { verificationToken: tokenQr },
              { ...opcionesFinal, idempotencyKey: `${claveBase}:inicio` },
            );
            if (
              !correspondeAlViaje(inicio.datos, viaje.requestId, viaje.driverId) ||
              !mismoUuid(inicio.datos.id, tripId) ||
              inicio.datos.state !== "IN_PROGRESS"
            ) {
              throw new ErrorApi(
                502,
                "No se pudo confirmar el inicio del viaje.",
                "TRANSICION_NO_CONFIRMADA",
              );
            }
            viajeFinal = inicio.datos;
            opcionesFinal = { ...credencial, ifMatch: inicio.etag, idempotencyKey: claveBase };
          }
        }

        if (viajeFinal.state !== "IN_PROGRESS") {
          throw new ErrorApi(
            409,
            "El estado actual del viaje no permite finalizarlo.",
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
            "No se pudo calcular la distancia recorrida del viaje.",
            "ORIGEN_NO_DISPONIBLE",
          );
        }

        estadoEsperado = "COMPLETED";
        // La versión de M6 desplegada exige `distanceKm`. Se calcula desde el
        // origen del viaje hasta la ubicación que M3 conoce del conductor.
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

async function iniciarViajeAction(
  ofertaId: string,
  tripId: string,
  idempotencyKey: string,
) {
  "use server";
  return ejecutarAccionViaje(ofertaId, tripId, "iniciar", undefined, idempotencyKey);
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

function viajeCerrado(viaje: ViajeM6): boolean {
  return viaje.state === "COMPLETED" || viaje.state === "CANCELLED";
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
    const sesion = await verificarSesion(token);

    if (!token || !sesion) {
      redirect("/login");
    }

    try {
      // La oferta es solo un selector. Si no viene por URL, se busca la
      // aceptación activa del conductor en M5; en ambos casos se verifica
      // server-side antes de usarla.
      if (!ofertaActiva) {
        try {
          const activa = await buscarOfertaAceptadaM5(sesion.idConductor);
          if (activa) ofertaActiva = activa.oferta_id;
        } catch {
          error = "No pudimos consultar tus ofertas.";
        }
      }

      if (!error && ofertaActiva && !esUuid(ofertaActiva)) {
        // #163.9: el parámetro no se usa para armar rutas si no es un UUID.
        error = "La oferta no es un identificador válido.";
      }

      if (!error && ofertaActiva) {
        const aceptada = await verificarOfertaParaViaje(
          ofertaActiva,
          sesion.idConductor,
        );

        if (!aceptada) {
          error = "No hay un viaje aceptado para mostrar.";
        } else if (
          !mismoUuid(aceptada.oferta_id, ofertaActiva) ||
          !mismoUuid(aceptada.id_conductor, sesion.idConductor)
        ) {
          error = "La oferta aceptada no corresponde a este conductor.";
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
            error = "El viaje todavía no está confirmado.";
          } else if (oferta || !viajeCerrado(correlacion.datos)) {
            // Desde la pestaña (sin oferta en la URL) un viaje cerrado ya no es el actual.
            viaje = viajeDesdeM6(correlacion.datos, sesion.idConductor);
          }
        }
      }
    } catch (err: unknown) {
      error = mensajeErrorIntegracion(normalizarError(err, "M6"));
    }
  }

  const viajeReal = !usaMocks() && ofertaActiva && viaje?.id_viaje
    ? { oferta: ofertaActiva, id: viaje.id_viaje }
    : null;

  return (
    <main className="pantalla">
      <header className="pantallaTitulo">
        <h1>
          Viaje en curso
        </h1>
        <p>
          {usaMocks()
            ? "Recorrido simulado de llegada, inicio y cierre del viaje"
            : "Seguimiento del viaje"}
        </p>
      </header>
      <ViajeEnCurso
        viaje={viaje}
        error={error}
        inicioSinQr={inicioSinQrHabilitado()}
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
