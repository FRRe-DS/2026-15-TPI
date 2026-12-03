import { uid } from "./ids.mock";
import type {
    EstadoConductor,
    EstadoOperativo,
    Solicitud,
    UbicacionConductor,
  } from "../lib/tipos";
  
  /**
   * Datos simulados del conductor en sesión, según el contrato 2.0.0.
   * Usan el conductor 1 y su vehículo 1 (ver conductores.mock.ts).
   */
  
  /** Un estado de ejemplo por cada estado operativo del contrato. */
  export const MOCK_ESTADOS_CONDUCTOR: Record<EstadoOperativo, EstadoConductor> = {
    DESCONECTADO: {
      id_conductor: uid(1),
      estado: "DESCONECTADO",
      id_vehiculo_activo: null,
      actualizado: "2026-11-10T08:00:00Z",
    },
    CONECTADO: {
      id_conductor: uid(1),
      estado: "CONECTADO",
      id_vehiculo_activo: uid(1),
      actualizado: "2026-11-10T09:00:00Z",
    },
    DISPONIBLE: {
      id_conductor: uid(1),
      estado: "DISPONIBLE",
      id_vehiculo_activo: uid(1),
      actualizado: "2026-11-10T09:30:00Z",
    },
    OCUPADO: {
      id_conductor: uid(1),
      estado: "OCUPADO",
      id_vehiculo_activo: uid(1),
      actualizado: "2026-11-10T18:44:10Z",
    },
  };
  
  /**
   * Ofertas M3 3.0.1 con los campos que M5 necesita para responder.
   * `id`, `id_viaje`, `respuesta` y `hora_rta` se conservan solo para el
   * recorrido demo heredado; no forman parte del contrato 3.0.1.
   */
  export const MOCK_OFERTA_FALLO_M3 = uid(344);

  export const MOCK_SOLICITUDES: Solicitud[] = [
    {
      oferta_id: uid(340),
      solicitud_id: uid(400),
      id: uid(340),
      id_conductor: uid(1),
      id_viaje: uid(5521),
      tipo_vehiculo: "AUTO",
      origen_latitud: -34.6037,
      origen_longitud: -58.3816,
      destino_latitud: -34.6083,
      destino_longitud: -58.3712,
      estado: "ACEPTADO",
      vence_en: "2026-11-10T18:45:30Z",
      respuesta: "ACEPTADO",
      hora_rta: "2026-11-10T18:44:10Z",
    },
    {
      oferta_id: uid(341),
      solicitud_id: uid(401),
      id: uid(341),
      id_conductor: uid(1),
      id_viaje: uid(5522),
      tipo_vehiculo: "AUTO",
      origen_latitud: -34.6037,
      origen_longitud: -58.3816,
      destino_latitud: -34.6083,
      destino_longitud: -58.3712,
      estado: "PENDIENTE",
      vence_en: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
      respuesta: null,
      hora_rta: null,
    },
    {
      oferta_id: uid(342),
      solicitud_id: uid(402),
      id: uid(342),
      id_conductor: uid(1),
      id_viaje: uid(5523),
      tipo_vehiculo: "MOTO",
      origen_latitud: -34.62,
      origen_longitud: -58.42,
      destino_latitud: -34.59,
      destino_longitud: -58.38,
      estado: "RECHAZADO",
      vence_en: "2026-11-10T17:20:30Z",
      respuesta: "RECHAZADO",
      hora_rta: "2026-11-10T17:19:50Z",
    },
    {
      oferta_id: uid(343),
      solicitud_id: uid(403),
      id: uid(343),
      id_conductor: uid(1),
      id_viaje: uid(5524),
      tipo_vehiculo: "AUTO",
      origen_latitud: -34.61,
      origen_longitud: -58.39,
      destino_latitud: -34.6,
      destino_longitud: -58.37,
      estado: "VENCIDA",
      vence_en: "2026-11-10T16:05:30Z",
      respuesta: null,
      hora_rta: null,
    },
    {
      oferta_id: MOCK_OFERTA_FALLO_M3,
      id: MOCK_OFERTA_FALLO_M3,
      solicitud_id: uid(404),
      id_conductor: uid(1),
      id_viaje: uid(5525),
      tipo_vehiculo: "AUTO",
      origen_latitud: -34.61,
      origen_longitud: -58.39,
      destino_latitud: -34.6,
      destino_longitud: -58.37,
      estado: "PENDIENTE",
      vence_en: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
    },
  ];

  const viajeDemoBase = {
    oferta_id: uid(340),
    id_viaje: uid(5521),
    id_cliente: uid(501),
  };

  export const MOCK_VIAJES = {
    aceptado: { ...viajeDemoBase, etapa: "aceptado" },
    llegada: { ...viajeDemoBase, etapa: "llegada" },
    en_curso: { ...viajeDemoBase, etapa: "en_curso" },
    completado: { ...viajeDemoBase, etapa: "completado" },
    cancelado: { ...viajeDemoBase, etapa: "cancelado" },
  } as const;
  
  /** Última ubicación informada por el conductor. */
  export const MOCK_UBICACION: UbicacionConductor = {
    id_conductor: uid(1),
    latitud: -34.6037,
    longitud: -58.3816,
    fecha_act_ubic: "2026-11-10T18:50:00Z",
  };
  
  /** Ubicación desconocida: los tres campos en null, nunca (0, 0). */
  export const MOCK_UBICACION_DESCONOCIDA: UbicacionConductor = {
    id_conductor: uid(1),
    latitud: null,
    longitud: null,
    fecha_act_ubic: null,
  };

  /**
   * Respuestas simuladas independientes para pruebas de M3, M5 y M6.
   * No prueban autorización real ni resuelven los gates T001-T005.
   */
  export const MOCK_M3_RESPUESTAS = {
    estado: {
      ok: true as const,
      status: 200,
      datos: { ...MOCK_ESTADOS_CONDUCTOR.DISPONIBLE },
    },
    ubicacion: {
      ok: true as const,
      status: 200,
      datos: { ...MOCK_UBICACION },
    },
    solicitudes: {
      ok: true as const,
      status: 200,
      datos: MOCK_SOLICITUDES.filter((solicitud) => solicitud.estado === "PENDIENTE"),
    },
    error422: {
      ok: false as const,
      status: 422,
      codigo: "CONDUCTOR_NO_HABILITADO",
      mensaje: "El conductor no está habilitado para la operación solicitada.",
    },
    error409: {
      ok: false as const,
      status: 409,
      codigo: "CONFLICTO_ESTADO",
      mensaje: "El estado del conductor cambió; actualizá la pantalla.",
    },
  } as const;

  export const MOCK_M5_RESPUESTAS = {
    aceptar: {
      ok: true as const,
      status: 200,
      datos: { repetida: false },
    },
    rechazar: {
      ok: true as const,
      status: 200,
      datos: { repetida: false },
    },
    errores: {
      401: { ok: false as const, status: 401, codigo: "NO_AUTORIZADO", mensaje: "Credencial inválida o ausente (mock)." },
      403: { ok: false as const, status: 403, codigo: "PROHIBIDO", mensaje: "Sin permiso para responder la oferta (mock)." },
      409: { ok: false as const, status: 409, codigo: "OFERTA_CONFLICTO", mensaje: "La oferta ya tiene respuesta (mock)." },
      410: { ok: false as const, status: 410, codigo: "OFERTA_VENCIDA", mensaje: "La oferta venció (mock)." },
      429: { ok: false as const, status: 429, codigo: "RATE_LIMIT", mensaje: "Demasiadas solicitudes (mock)." },
      503: { ok: false as const, status: 503, codigo: "SERVICIO_NO_DISPONIBLE", mensaje: "M5 no disponible (mock)." },
    },
  } as const;

  export const MOCK_M6_RESPUESTAS = {
    arrived: {
      ok: true as const,
      status: 200,
      datos: { id: uid(5521), state: "DRIVER_ARRIVED" },
    },
    start: {
      ok: true as const,
      status: 200,
      datos: { id: uid(5521), state: "IN_PROGRESS" },
    },
    complete: {
      ok: true as const,
      status: 200,
      datos: { id: uid(5521), state: "COMPLETED" },
    },
    cancel: {
      ok: true as const,
      status: 200,
      datos: { id: uid(5521), state: "CANCELLED" },
    },
    errores: {
      401: { ok: false as const, status: 401, codigo: "NO_AUTORIZADO", mensaje: "Token M6 inválido (mock)." },
      403: { ok: false as const, status: 403, codigo: "PROHIBIDO", mensaje: "Rol/conductor no autorizado (mock)." },
      404: { ok: false as const, status: 404, codigo: "VIAJE_NO_ENCONTRADO", mensaje: "Viaje no encontrado (mock)." },
      409: { ok: false as const, status: 409, codigo: "ESTADO_CONFLICTO", mensaje: "Transición inválida (mock)." },
      412: { ok: false as const, status: 412, codigo: "PRECONDICION_FALLIDA", mensaje: "ETag/If-Match no coincide (mock)." },
      503: { ok: false as const, status: 503, codigo: "SERVICIO_NO_DISPONIBLE", mensaje: "M6 no disponible (mock)." },
    },
  } as const;