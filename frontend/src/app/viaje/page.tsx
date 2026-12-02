import React from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import {
  ErrorApi,
  actualizarEstado,
  calificarCliente as calificarClienteM3,
} from "../../lib/api";
import { NOMBRE_COOKIE_SESION, leerSesion } from "../../lib/sesion";
import {
  buscarViajePorSolicitud,
  type ViajeM6,
} from "../../lib/api.m6";
import {
  obtenerCredencialM6,
  verificarOfertaAceptadaM5,
} from "../../lib/credencialM6";
import {
  MOCK_ESTADOS_CONDUCTOR,
  MOCK_SOLICITUDES,
  MOCK_UBICACION,
  MOCK_VIAJES,
} from "../../mocks/conductor.mock";
import { ViajeEnCurso, type ViajeDetalle } from "../../components/ViajeEnCurso";
import type {
  CalificacionClienteRequest,
  EstadoConductorRequest,
  UbicacionConductor,
} from "../../lib/tipos";

export const dynamic = "force-dynamic";

function usaMocks(): boolean {
  return process.env.USE_MOCK === "true";
}

function mensajeDe(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function viajeDesdeM6(viaje: ViajeM6, idConductor: string): ViajeDetalle {
  return {
    id: viaje.requestId,
    id_viaje: viaje.id,
    id_solicitud: viaje.requestId,
    id_cliente: viaje.clientId,
    id_conductor: idConductor,
    estado: "OCUPADO",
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

  if (usaMocks()) return;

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
    const solicitudAceptada = oferta
      ? MOCK_SOLICITUDES.find(
          (s) => s.oferta_id === oferta && s.estado === "ACEPTADO",
        )
      : MOCK_SOLICITUDES.find((s) => s.estado === "ACEPTADO");
    const viajeMock = solicitudAceptada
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
      // La oferta es solo el selector que llega por URL. No se toma como
      // prueba de aceptación: M3 no registra la respuesta de la oferta y el
      // navegador puede modificar el query. La aceptación debe verificarse
      // server-side contra el conductor autenticado (T002/M5).
      if (!oferta) {
        error =
          "No se puede mostrar el viaje real: falta la oferta aceptada verificable. Abrí el viaje desde la oferta aceptada.";
      } else {
        const aceptada = await verificarOfertaAceptadaM5(
          oferta,
          sesion.idConductor,
        );

        if (!aceptada) {
          error =
            "No se puede mostrar el viaje real: no existe una oferta aceptada verificable para el conductor autenticado.";
        } else if (
          aceptada.oferta_id !== oferta ||
          aceptada.id_conductor !== sesion.idConductor
        ) {
          error =
            "No se puede mostrar el viaje real: la aceptación verificada no corresponde a la oferta solicitada y al conductor autenticado.";
        } else {
          const credencial = obtenerCredencialM6(token);
          const correlacion = await buscarViajePorSolicitud(
            aceptada.solicitud_id,
            credencial,
          );

          if (!correlacion) {
            error =
              "No se puede mostrar el viaje real: no existe una correlación autorizada y exacta entre la solicitud aceptada y un viaje activo de M6.";
          } else {
            viaje = viajeDesdeM6(correlacion.datos, sesion.idConductor);
          }
        }
      }
    } catch (err: unknown) {
      error = `No se puede mostrar el viaje real: ${mensajeDe(err)}`;
    }
  }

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
        finalizarViaje={finalizarViajeAction}
        calificarCliente={calificarClienteAction}
        modoSimulado={usaMocks()}
        etapaInicial={etapaDemo}
      />
    </main>
  );
}
