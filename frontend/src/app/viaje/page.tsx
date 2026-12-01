import React from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import {
  ErrorApi,
  actualizarEstado,
  calificarCliente as calificarClienteM3,
  listarSolicitudes,
} from "../../lib/api";
import { NOMBRE_COOKIE_SESION, leerSesion } from "../../lib/sesion";
import {
  MOCK_SOLICITUDES,
  MOCK_UBICACION,
  MOCK_VIAJES,
} from "../../mocks/conductor.mock";
import { ViajeEnCurso, type ViajeDetalle } from "../../components/ViajeEnCurso";
import { PantallaConductor } from "../../components/PantallaConductor";
import { guardarEstadoDemo, leerEstadoDemo } from "../../lib/estado-demo";
import type {
  CalificacionClienteRequest,
  EstadoConductorRequest,
  UbicacionConductor,
} from "../../lib/tipos";

export const dynamic = "force-dynamic";

function usaMocks(): boolean {
  return process.env.USE_MOCK === "true";
}

async function finalizarViajeMock(
  _cambios?: EstadoConductorRequest,
): Promise<void> {
  const estadoDemo = await leerEstadoDemo();
  await guardarEstadoDemo({
    ...estadoDemo,
    estado: "DISPONIBLE",
    etapaViaje: "completado",
  });
}

async function limpiarViajeDemo(): Promise<void> {
  "use server";

  if (!usaMocks()) return;

  const estadoDemo = await leerEstadoDemo();
  await guardarEstadoDemo({
    ...estadoDemo,
    ofertaActiva: null,
    etapaViaje: null,
  });
}

interface ConfirmacionCierreM6 {
  estado: "COMPLETED" | "CANCELLED";
}

function exigirCierreConfirmado(
  confirmacion: ConfirmacionCierreM6 | null,
): void {
  if (
    confirmacion?.estado !== "COMPLETED" &&
    confirmacion?.estado !== "CANCELLED"
  ) {
    throw new ErrorApi(
      409,
      "El cierre del viaje debe confirmarse en M6 antes de volver a DISPONIBLE.",
      "VIAJE_NO_CONFIRMADO",
    );
  }
}

function exigirViajeCompletado(
  confirmacion: ConfirmacionCierreM6 | null,
): void {
  if (confirmacion?.estado !== "COMPLETED") {
    throw new ErrorApi(
      409,
      "La calificación requiere que M6 confirme el viaje como completado.",
      "VIAJE_NO_CONFIRMADO",
    );
  }
}

async function finalizarViajeAction(
  cambios?: EstadoConductorRequest,
): Promise<void> {
  "use server";

  if (usaMocks()) {
    return finalizarViajeMock(cambios);
  }

  const token = (await cookies()).get(NOMBRE_COOKIE_SESION)?.value;
  const sesion = leerSesion(token);

  if (!token || !sesion) {
    redirect("/login");
  }

  // M6 todavía no está integrado (gates T001/T003/T005). No se acepta una
  // confirmación enviada por el navegador: la acción server-side de M6 deberá
  // aportar el resultado real COMPLETED/CANCELLED.
  exigirCierreConfirmado(null);

  await actualizarEstado(
    sesion.idConductor,
    { ...cambios, estado: "DISPONIBLE" },
    { token },
  );
}

async function calificarClienteAction(
  calificacion: CalificacionClienteRequest,
): Promise<void> {
  "use server";

  if (usaMocks()) {
    return limpiarViajeDemo();
  }

  const token = (await cookies()).get(NOMBRE_COOKIE_SESION)?.value;
  const sesion = leerSesion(token);

  if (!token || !sesion) {
    redirect("/login");
  }

  // La calificación real queda bloqueada hasta poder verificar el cierre en M6.
  exigirViajeCompletado(null);
  await calificarClienteM3(sesion.idConductor, calificacion, { token });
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
    const estadoDemo = await leerEstadoDemo();
    const ofertaActiva = oferta ?? estadoDemo.ofertaActiva;
    const solicitudAceptada = ofertaActiva
      ? MOCK_SOLICITUDES.find((solicitud) => {
          if (solicitud.oferta_id !== ofertaActiva) return false;
          if (estadoDemo.ofertaActiva === ofertaActiva) {
            return estadoDemo.respuestas[ofertaActiva] === "ACEPTADO";
          }
          return (
            !estadoDemo.persistido &&
            solicitud.estado === "ACEPTADO"
          );
        })
      : !estadoDemo.persistido
        ? MOCK_SOLICITUDES.find((solicitud) => solicitud.estado === "ACEPTADO")
        : undefined;
    const viajeFixture = solicitudAceptada
      ? Object.values(MOCK_VIAJES).find(
          (mock) =>
            mock.etapa === "aceptado" &&
            mock.oferta_id === solicitudAceptada.oferta_id &&
            mock.id_viaje === solicitudAceptada.id_viaje,
        )
      : undefined;
    const viajeMock = solicitudAceptada
      ? viajeFixture ??
        (estadoDemo.ofertaActiva === solicitudAceptada.oferta_id
          ? {
              ...MOCK_VIAJES.aceptado,
              oferta_id: solicitudAceptada.oferta_id,
              id_viaje: solicitudAceptada.id_viaje ?? null,
              etapa: "aceptado" as const,
            }
          : undefined)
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
      etapaDemo = estadoDemo.etapaViaje ?? viajeMock.etapa;
      ubicacion = MOCK_UBICACION;
    }
  } else {
    const token = (await cookies()).get(NOMBRE_COOKIE_SESION)?.value;
    const sesion = leerSesion(token);

    if (!token || !sesion) {
      redirect("/login");
    }

    try {
      const solicitudes = await listarSolicitudes(sesion.idConductor, {
        token,
        estado: "ACEPTADO",
      });
      const activa = oferta
        ? solicitudes.find(
            (s) => s.oferta_id === oferta && s.estado === "ACEPTADO",
          )
        : solicitudes.find((s) => s.estado === "ACEPTADO");
      if (oferta && !activa) {
        error = "La oferta indicada no existe o no está aceptada para este conductor.";
      } else if (activa) {
        error =
          "No se puede mostrar el viaje real: falta una correlación autorizada entre la oferta aceptada y el tripId de M6.";
      }
    } catch (err: unknown) {
      error = err instanceof Error ? err.message : String(err);
    }
  }

  return (
    <PantallaConductor
      titulo="Viaje en curso"
      descripcion={
        usaMocks()
          ? "Recorrido simulado de llegada, inicio y cierre del viaje."
          : "El viaje real requiere una asignación M6 correlacionada."
      }
    >
      <ViajeEnCurso
        viaje={viaje}
        error={error}
        ubicacion={ubicacion}
        finalizarViaje={finalizarViajeAction}
        calificarCliente={calificarClienteAction}
        cerrarViaje={limpiarViajeDemo}
        modoSimulado={usaMocks()}
        etapaInicial={etapaDemo}
      />
    </PantallaConductor>
  );
}
