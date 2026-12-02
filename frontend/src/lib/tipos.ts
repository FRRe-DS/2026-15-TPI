import type { ErrorIntegracion } from "./errorIntegracion";

/**
 * Tipos basados en el contrato docs/contract/openapi.yaml (2.0.0) del Módulo M3
 */

export type EstadoHabilitacion =
  | "PENDIENTE"
  | "OBSERVADA"
  | "APROBADA"
  | "SUSPENDIDA"
  | "RECHAZADA";

export type AccionHabilitacion =
  | "ALTA"
  | "APROBAR"
  | "OBSERVAR"
  | "SUSPENDER"
  | "RECHAZAR";

export type TipoVehiculo = "AUTO" | "MOTO";

export type TipoServicio = "PASAJEROS" | "ENVIOS";

export type EstadoDocumento = "VIGENTE" | "VENCIDO";

/** Qué está haciendo el conductor ahora. OCUPADO lo asigna M3 al aceptar una solicitud. */
export type EstadoOperativo =
  | "DESCONECTADO"
  | "CONECTADO"
  | "DISPONIBLE"
  | "OCUPADO";

/** Estados que el contrato 3.0.1 admite en PATCH /conductores/{id}/estado. La UI solo ofrece un subconjunto. */
export type EstadoOperativoPedible = EstadoOperativo;

/** Estados que M3 3.0.1 expone para una oferta. */
export type EstadoOfertaM3 = "PENDIENTE" | "VENCIDA";

/**
 * Estados locales que la app usa después de responder en M5 o de actualizar M3.
 * No forman parte de `GET /conductores/{id}/solicitudes`: M3 nunca registra la
 * respuesta. Se conservan mientras T011 siga pendiente.
 */
export type EstadoOfertaLocal = "ACEPTADO" | "RECHAZADO" | "OCUPADO";

export type EstadoSolicitud = EstadoOfertaM3 | EstadoOfertaLocal;

/** Respuesta aceptada por M5 1.5.0 (enum en minúscula). */
export type RespuestaOferta = "aceptado" | "rechazado";

/** Se mantienen los valores en mayúscula para el cliente heredado del demo. */
export type RespuestaSolicitud = RespuestaOferta | "ACEPTADO" | "RECHAZADO";

/**
 * Cuerpo que la UI entrega a la server action. `id_conductor` es el nombre que
 * devuelve M3; la action lo traduce a `conductor_id` antes de llamar a M5.
 */
export interface RespuestaOfertaRequest {
  solicitud_id: string;
  oferta_id: string;
  id_conductor: string;
  respuesta: RespuestaOferta;
}

export interface DocumentoConductor {
  id_conductor: string;
  tipo: string;
  numero: string;
  categoria?: string;
  fecha_emision: string;
  fecha_vencimiento: string;
  url_archivo: string;
  estado: EstadoDocumento;
}

export interface VehiculoResumen {
  id: string;
  tipo: TipoVehiculo;
  patente: string;
  marca: string;
  modelo: string;
  anio: number;
  habilitacion: EstadoHabilitacion;
}

export interface Conductor {
  id: string;
  dni: string;
  nombre: string;
  apellido: string;
  telefono: string;
  email: string;
  habilitacion: EstadoHabilitacion;
  estado: EstadoOperativo;
  puntaje_promedio?: number | null;
  cantidad_calificaciones?: number;
  documentos: DocumentoConductor[];
  vehiculos: VehiculoResumen[];
}

export interface ConductorConUbicacion extends Conductor {
  id_vehiculo_activo?: string | null;
  latitud?: number | null;
  longitud?: number | null;
  fecha_act_ubic?: string | null;
}

export interface CalificacionClienteRequest {
  id_viaje: string;
  id_cliente: string;
  puntaje_cli: number;
  comentario_cli?: string;
}

export type DatosCalificacionCliente = Pick<
  CalificacionClienteRequest, "puntaje_cli" | "comentario_cli"
>;

export type ResultadoCalificacionCliente =
  | { ok: true }
  | { ok: false; mensaje: string; conflicto: boolean; error: ErrorIntegracion };

export interface CalificacionCliente {
  id: string;
  id_viaje: string;
  id_conductor: string;
  id_cliente: string;
  puntaje_cli: number;
  comentario_cli?: string | null;
  fecha: string;
}

/**
 * Cuerpo de PATCH /conductores/{id}/estado.
 * Hay que mandar al menos un campo, y latitud y longitud van juntas.
 */
export interface EstadoConductorRequest {
  estado?: EstadoOperativoPedible;
  id_vehiculo_activo?: string | null;
  latitud?: number;
  longitud?: number;
}

export interface EstadoConductor {
  id_conductor: string;
  estado: EstadoOperativo;
  id_vehiculo_activo?: string | null;
  actualizado: string;
}

/** Los tres campos en null significan ubicación desconocida. */
export interface UbicacionConductor {
  id_conductor: string;
  latitud: number | null;
  longitud: number | null;
  fecha_act_ubic: string | null;
}

/** Coordenadas que acepta el PATCH 3.0.1. M3 fija `fecha_act_ubic` con la hora del servidor. */
export interface UbicacionConductorRequest {
  latitud: number;
  longitud: number;
}

/** Oferta devuelta por `GET /conductores/{id_conductor}/solicitudes` (M3 3.0.1). */
export interface Solicitud {
  oferta_id: string;
  solicitud_id: string;
  id_conductor: string;
  tipo_vehiculo: TipoVehiculo;
  origen_latitud: number;
  origen_longitud: number;
  destino_latitud: number;
  destino_longitud: number;
  estado: EstadoSolicitud;
  vence_en: string;

  /** Campos 2.0.0 conservados para las pantallas demo/viaje heredadas. */
  id?: string;
  id_viaje?: string | null;
  respuesta?: RespuestaSolicitud | null;
  hora_rta?: string | null;

  /**
   * M5 ya confirmó la aceptación pero el PATCH a M3 falló. La app mantiene la
   * asignación visible como ACEPTADO y ofrece reintentar la sincronización de
   * M3 después de reconfirmar la aceptación en M5.
   */
  error_estado?: string | null;
}

/** Resultado mínimo del server action; la UI lo fusiona con la oferta original. */
export type ResultadoResponderOferta = Partial<Solicitud> &
  Pick<Solicitud, "estado"> & { falloEstado?: ErrorIntegracion };

export type RespuestaAccionOferta = ResultadoResponderOferta |
  { fallo: ErrorIntegracion; decisionIncierta: RespuestaOferta | null };

export interface RespuestaSolicitudRequest {
  respuesta: RespuestaSolicitud;
  hora_rta: string;
}
export type ResultadoConsultaOferta =
  | { estado: "ACEPTADO" | "RECHAZADO" }
  | { fallo: ErrorIntegracion };
