import { leerRetryAfter } from "./errorIntegracion";
import { obtenerToken } from "./token";
import type {
  ConductorConUbicacion,
  CalificacionCliente,
  CalificacionClienteRequest,
  EstadoConductor,
  EstadoConductorRequest,
  EstadoOperativo,
  EstadoSolicitud,
  RespuestaSolicitudRequest,
  Solicitud,
  TipoVehiculo,
  TipoServicio,
  UbicacionConductor,
} from "./tipos";
import { esUuid } from "./ids";

export class ErrorApi extends Error {
  readonly status: number;
  readonly codigo?: string;

  constructor(status: number, mensaje: string, codigo?: string, readonly reintentarDesde?: number) {
    super(mensaje);
    this.name = "ErrorApi";
    this.status = status;
    this.codigo = codigo;
  }
}

export interface FiltrosListarConductores {
  estado?: EstadoOperativo;
  habilitado?: boolean;
  tipo_vehiculo?: TipoVehiculo;
  tipo_servicio?: TipoServicio;
  latitud?: number;
  longitud?: number;
}

export interface ListarConductoresOpciones {
  apiUrl?: string;
  token?: string;
  filtros?: FiltrosListarConductores;
}

export async function listarConductores(
  opciones?: ListarConductoresOpciones
): Promise<ConductorConUbicacion[]> {
  const token = opciones?.token ?? (await obtenerToken());
  const rawApiUrl = opciones?.apiUrl ?? process.env.API_URL ?? "http://localhost:8080/api/v1";
  const apiUrl = rawApiUrl.replace(/\/$/, "");

  let url = `${apiUrl}/conductores`;

  if (opciones?.filtros) {
    const params = new URLSearchParams();
    if (opciones.filtros.estado) {
      params.append("estado", opciones.filtros.estado);
    }
    if (opciones.filtros.habilitado !== undefined) {
      params.append("habilitado", String(opciones.filtros.habilitado));
    }
    if (opciones.filtros.tipo_vehiculo) {
      params.append("tipo_vehiculo", opciones.filtros.tipo_vehiculo);
    }
    if (opciones.filtros.tipo_servicio) {
      params.append("tipo_servicio", opciones.filtros.tipo_servicio);
    }
    if (opciones.filtros.latitud !== undefined) {
      params.append("latitud", String(opciones.filtros.latitud));
    }
    if (opciones.filtros.longitud !== undefined) {
      params.append("longitud", String(opciones.filtros.longitud));
    }
    const queryString = params.toString();
    if (queryString) {
      url += `?${queryString}`;
    }
  }

  let response: Response;
  try {
    response = await fetch(url, {
      method: "GET",
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: "application/json",
      },
    });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    throw new ErrorApi(0, `Error de conexión con la API: ${msg}`);
  }

  if (!response.ok) {
    let mensaje = `Error HTTP ${response.status}`;
    let codigo: string | undefined;

    try {
      const errBody = await response.json();
      if (errBody && typeof errBody === "object") {
        if (typeof errBody.mensaje === "string") {
          mensaje = errBody.mensaje;
        }
        if (typeof errBody.codigo === "string") {
          codigo = errBody.codigo;
        }
      }
    } catch {
      mensaje = response.statusText || mensaje;
    }

    throw new ErrorApi(response.status, mensaje, codigo, leerRetryAfter(response));
  }

  return (await response.json()) as ConductorConUbicacion[];
}

export interface OpcionesConductor {
  token: string;
  apiUrl?: string;
}

function resolverApiUrl(apiUrl?: string): string {
  const crudo = apiUrl ?? process.env.API_URL ?? "http://localhost:8080/api/v1";
  return crudo.replace(/\/$/, "");
}

async function leerError(response: Response): Promise<ErrorApi> {
  let mensaje = `Error HTTP ${response.status}`;
  let codigo: string | undefined;

  try {
    const cuerpo = await response.json();
    if (cuerpo && typeof cuerpo === "object") {
      if (typeof cuerpo.mensaje === "string") mensaje = cuerpo.mensaje;
      if (typeof cuerpo.codigo === "string") codigo = cuerpo.codigo;
    }
  } catch {
    mensaje = response.statusText || mensaje;
  }

  return new ErrorApi(response.status, mensaje, codigo, leerRetryAfter(response));
}

async function pedir<T>(
  ruta: string,
  metodo: "GET" | "PATCH" | "POST",
  opciones: OpcionesConductor,
  cuerpo?: unknown
): Promise<T> {
  const headers: Record<string, string> = {
    Authorization: `Bearer ${opciones.token}`,
    Accept: "application/json",
  };
  if (cuerpo !== undefined) headers["Content-Type"] = "application/json";

  const signal = AbortSignal.timeout(10_000);
  let response: Response;
  try {
    response = await fetch(`${resolverApiUrl(opciones.apiUrl)}${ruta}`, {
      method: metodo,
      headers,
      signal,
      body: cuerpo !== undefined ? JSON.stringify(cuerpo) : undefined,
    });
  } catch (err: unknown) {
    if (signal.aborted) throw new ErrorApi(0, "M3 no respondió a tiempo.", "TIEMPO_AGOTADO");
    const msg = err instanceof Error ? err.message : String(err);
    throw new ErrorApi(0, `Error de conexión con la API: ${msg}`);
  }

  if (!response.ok) throw await leerError(response);
  return (await response.json().catch(() => {
    if (signal.aborted) throw new ErrorApi(0, "M3 no respondió a tiempo.", "TIEMPO_AGOTADO");
    throw new ErrorApi(502, "M3 devolvió una respuesta inconsistente.", "RESPUESTA_INCONSISTENTE");
  })) as T;
}

/** Corta antes de pedir: un id que no es UUID no llega a la URL (evita rutas como `../x`). */
function exigirUuid(id: string, descripcion: string): string {
  if (!esUuid(id)) {
    throw new ErrorApi(400, `El id ${descripcion} no es un UUID válido.`, "ID_INVALIDO");
  }
  return id;
}

/** Valida las coordenadas del contrato 3.0.1: van juntas, son finitas y están en rango. */
function validarCoordenadas(cambios: EstadoConductorRequest): void {
  const { latitud, longitud } = cambios;
  if ((latitud === undefined) !== (longitud === undefined)) {
    throw new ErrorApi(
      400,
      "Latitud y longitud deben informarse juntas.",
      "COORDENADAS_INCOMPLETAS"
    );
  }

  if (latitud === undefined || longitud === undefined) return;

  const latitudValida = Number.isFinite(latitud) && latitud >= -90 && latitud <= 90;
  const longitudValida =
    Number.isFinite(longitud) && longitud >= -180 && longitud <= 180;

  if (!latitudValida || !longitudValida) {
    throw new ErrorApi(
      400,
      "Latitud y longitud deben ser números finitos dentro del rango del contrato.",
      "COORDENADAS_INVALIDAS"
    );
  }
}

export async function obtenerEstado(idConductor: string, opciones: OpcionesConductor) {
  return await pedir<EstadoConductor>(`/conductores/${exigirUuid(idConductor, "del conductor")}/estado`, "GET", opciones);
}

export async function obtenerConductor(
  idConductor: string,
  opciones: OpcionesConductor
) {
  return await pedir<ConductorConUbicacion>(
    `/conductores/${exigirUuid(idConductor, "del conductor")}`,
    "GET",
    opciones
  );
}

export async function actualizarEstado(
  idConductor: string,
  cambios: EstadoConductorRequest,
  opciones: OpcionesConductor
) {
  validarCoordenadas(cambios);
  return await pedir<EstadoConductor>(`/conductores/${exigirUuid(idConductor, "del conductor")}/estado`, "PATCH", opciones, cambios);
}

export async function obtenerUbicacion(idConductor: string, opciones: OpcionesConductor) {
  return await pedir<UbicacionConductor>(`/conductores/${exigirUuid(idConductor, "del conductor")}/ubicacion`, "GET", opciones);
}

export interface OpcionesListarSolicitudes extends OpcionesConductor {
  estado?: EstadoSolicitud;
}

function textoObligatorio(valor: unknown, campo: string): string {
  if (typeof valor !== "string" || valor.trim() === "") {
    throw new ErrorApi(400, `La oferta no tiene un ${campo} válido.`, "DATOS_INVALIDOS");
  }
  return valor;
}

function numeroObligatorio(valor: unknown, campo: string): number {
  if (typeof valor !== "number" || !Number.isFinite(valor)) {
    throw new ErrorApi(400, `La oferta no tiene un ${campo} válido.`, "DATOS_INVALIDOS");
  }
  return valor;
}

/** Traduce y valida una oferta de M3 3.0.1 al modelo usado por la UI. */
export function mapearOfertaM3(cruda: unknown): Solicitud {
  if (cruda === null || typeof cruda !== "object" || Array.isArray(cruda)) {
    throw new ErrorApi(400, "La respuesta de ofertas no es válida.", "DATOS_INVALIDOS");
  }

  const oferta = cruda as Record<string, unknown>;
  const oferta_id = exigirUuid(textoObligatorio(oferta.oferta_id ?? oferta.id, "oferta_id"), "de la oferta");
  const solicitud_id = exigirUuid(textoObligatorio(oferta.solicitud_id, "solicitud_id"), "de la solicitud");
  const id_conductor = exigirUuid(
    textoObligatorio(oferta.id_conductor, "id_conductor"),
    "del conductor",
  );
  const tipo = textoObligatorio(oferta.tipo_vehiculo, "tipo_vehiculo");
  if (tipo !== "AUTO" && tipo !== "MOTO") {
    throw new ErrorApi(400, "La oferta tiene un tipo_vehiculo desconocido.", "DATOS_INVALIDOS");
  }

  const estado = oferta.estado;
  const estadosValidos: EstadoSolicitud[] = [
    "PENDIENTE",
    "VENCIDA",
    "ACEPTADO",
    "RECHAZADO",
    "OCUPADO",
  ];
  if (!estadosValidos.includes(estado as EstadoSolicitud)) {
    throw new ErrorApi(400, "La oferta tiene un estado desconocido.", "DATOS_INVALIDOS");
  }

  return {
    oferta_id,
    solicitud_id,
    id_conductor,
    tipo_vehiculo: tipo,
    origen_latitud: numeroObligatorio(oferta.origen_latitud, "origen_latitud"),
    origen_longitud: numeroObligatorio(oferta.origen_longitud, "origen_longitud"),
    destino_latitud: numeroObligatorio(oferta.destino_latitud, "destino_latitud"),
    destino_longitud: numeroObligatorio(oferta.destino_longitud, "destino_longitud"),
    estado: estado as EstadoSolicitud,
    vence_en: textoObligatorio(oferta.vence_en, "vence_en"),
    // Compatibilidad con el modo demo y la pantalla de viaje heredada.
    id: oferta_id,
    id_viaje: typeof oferta.id_viaje === "string" ? oferta.id_viaje : null,
  };
}

export async function listarSolicitudes(idConductor: string, opciones: OpcionesListarSolicitudes) {
  const { estado, ...base } = opciones;
  const consulta = estado ? `?${new URLSearchParams({ estado }).toString()}` : "";
  const crudas = await pedir<unknown[]>(
    `/conductores/${exigirUuid(idConductor, "del conductor")}/solicitudes${consulta}`,
    "GET",
    base,
  );
  return crudas.map(mapearOfertaM3);
}

export async function responderSolicitud(
  idSolicitud: string,
  respuesta: RespuestaSolicitudRequest,
  opciones: OpcionesConductor
) {
  return await pedir<Solicitud>(`/solicitudes/${exigirUuid(idSolicitud, "de la solicitud")}`, "POST", opciones, respuesta);
}

export async function calificarCliente(
  idConductor: string,
  calificacion: CalificacionClienteRequest,
  opciones: OpcionesConductor
) {
  const conductorId = exigirUuid(idConductor, "del conductor");
  exigirUuid(calificacion.id_viaje, "del viaje");
  exigirUuid(calificacion.id_cliente, "del cliente");

  if (
    !Number.isInteger(calificacion.puntaje_cli) ||
    calificacion.puntaje_cli < 1 ||
    calificacion.puntaje_cli > 5 ||
    (calificacion.comentario_cli !== undefined &&
      (typeof calificacion.comentario_cli !== "string" ||
        Array.from(calificacion.comentario_cli).length > 500))
  ) {
    throw new ErrorApi(
      400,
      "La calificación debe ser un entero entre 1 y 5 y el comentario no puede superar 500 caracteres.",
      "DATOS_INVALIDOS"
    );
  }

  return await pedir<CalificacionCliente>(
    `/conductores/${conductorId}/calificaciones-cliente`,
    "POST",
    opciones,
    calificacion
  );
}
