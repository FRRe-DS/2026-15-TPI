import type { ErrorIntegracion } from "./errorIntegracion";
import type { EstadoViajeM6 } from "./api.m6";

export const motivosCancelacionConductor = [
  { valor: "VEHICLE_PROBLEM", etiqueta: "Problema con el vehículo" },
  { valor: "ORIGIN_UNREACHABLE", etiqueta: "No se puede llegar al origen" },
  { valor: "OTHER", etiqueta: "Otro motivo" },
  { valor: "CLIENT_NO_SHOW", etiqueta: "El pasajero no se presentó" },
] as const;

/** Texto para el conductor de cada estado de M6 (los enums del contrato están en inglés). */
export const etiquetasEstadoViajeM6: Record<EstadoViajeM6, string> = {
  PENDING_ARRIVAL: "Yendo al origen",
  DRIVER_ARRIVED: "Llegada registrada",
  IN_PROGRESS: "En viaje",
  COMPLETED: "Completado",
  CANCELLED: "Cancelado",
};

export function puedeCancelarViajeM6(estado: EstadoViajeM6) {
  return estado === "PENDING_ARRIVAL" || estado === "DRIVER_ARRIVED";
}

export function esEstadoViajeM6(estado: unknown): estado is EstadoViajeM6 {
  return estado === "PENDING_ARRIVAL" || estado === "DRIVER_ARRIVED" ||
    estado === "IN_PROGRESS" || estado === "COMPLETED" || estado === "CANCELLED";
}

export interface ResultadoDisponibilidad {
  liberado: boolean;
  motivo?: string;
}

export type ResultadoAccionViaje =
  | { ok: true; estado: EstadoViajeM6; disponibilidad?: ResultadoDisponibilidad }
  | { ok: false; mensaje: string; error?: ErrorIntegracion };
