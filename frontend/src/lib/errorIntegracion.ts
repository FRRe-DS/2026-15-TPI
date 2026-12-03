export class ErrorApi extends Error {
  readonly status: number;
  readonly codigo?: string;

  constructor(status: number, mensaje: string, codigo?: string, readonly reintentarEnSegundos?: number) {
    super(mensaje);
    this.name = "ErrorApi";
    this.status = status;
    this.codigo = codigo;
  }
}

export interface ErrorIntegracion {
  modulo: "M3" | "M5" | "M6" | "frontend";
  status: number | null;
  codigo: string | null;
  motivo?: string;
  mensaje: string;
  reintentarEnSegundos: number | null;
  incierto: boolean;
}

export const MAX_RETRY_AFTER_SEGUNDOS = 900;

function limitarEspera(segundos: number | null | undefined): number | null {
  return typeof segundos === "number" && Number.isFinite(segundos) && segundos > 0
    ? Math.min(MAX_RETRY_AFTER_SEGUNDOS, Math.ceil(segundos)) : null;
}

function leerFechaHttp(valor: string | null, referencia: number): number | undefined {
  if (!valor) return;
  const imf = /^(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun), (\d{2}) ([A-Z][a-z]{2}) (\d{4}) (\d{2}:\d{2}:\d{2}) GMT$/.exec(valor);
  const rfc850 = /^(?:Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday), (\d{2})-([A-Z][a-z]{2})-(\d{2}) (\d{2}:\d{2}:\d{2}) GMT$/.exec(valor);
  const asctime = /^(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun) ([A-Z][a-z]{2}) ( \d|\d{2}) (\d{2}:\d{2}:\d{2}) (\d{4})$/.exec(valor);
  if (!imf && !rfc850 && !asctime) return;

  const [, dia, mes, anio, hora] = imf ?? rfc850 ?? [
    "", asctime![2], asctime![1], asctime![4], asctime![3],
  ];
  const meses = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const indiceMes = meses.indexOf(mes);
  if (indiceMes === -1) return;
  const [h, m, seg] = hora.split(":").map(Number);
  if (h > 23 || m > 59 || seg > 60) return;

  let anioCompleto = Number(anio);
  const fecha = new Date(0);
  fecha.setUTCHours(h, m, Math.min(seg, 59), 0);
  if (rfc850) {
    const limite = new Date(referencia);
    limite.setUTCFullYear(limite.getUTCFullYear() + 50);
    anioCompleto += Math.floor(limite.getUTCFullYear() / 100) * 100;
    fecha.setUTCFullYear(anioCompleto, indiceMes, Number(dia));
    if (fecha.getTime() > limite.getTime()) anioCompleto -= 100;
  }
  fecha.setUTCFullYear(anioCompleto, indiceMes, Number(dia));
  if (fecha.getUTCDate() !== Number(dia) || fecha.getUTCMonth() !== indiceMes) return;

  return fecha.getTime() + (seg === 60 ? 1000 : 0);
}

export function leerRetryAfter(response: Response): number | undefined {
  if (response.status !== 429 && response.status !== 503) return;
  const valor = response.headers?.get("Retry-After")?.trim();
  if (!valor) return;
  if (/^\d+$/.test(valor)) {
    const digitos = valor.replace(/^0+/, "");
    if (digitos.length > 3) return MAX_RETRY_AFTER_SEGUNDOS;
    return limitarEspera(Number(digitos)) ?? undefined;
  }

  const ahora = Date.now();
  const referencia = leerFechaHttp(response.headers?.get("Date")?.trim() ?? null, ahora) ?? ahora;
  const fecha = leerFechaHttp(valor, referencia);
  return fecha === undefined ? undefined : limitarEspera((fecha - referencia) / 1000) ?? undefined;
}

/** Llamar en el navegador al recibir un resultado, antes de guardar el bloqueo. */
export function calcularVencimientoReintento(segundos: number | null | undefined): number | null {
  const espera = limitarEspera(segundos);
  return espera === null ? null : Date.now() + espera * 1000;
}

const mensajesPorEstado: Partial<Record<number, string>> = {
  400: "Los datos de la operación no son válidos.",
  401: "No se pudo autenticar la operación. Verificá tu sesión.",
  403: "No tenés autorización para esta operación.",
  404: "El recurso ya no está disponible o no pertenece a tu cuenta.",
  409: "La operación entra en conflicto con el estado actual. Consultá el estado antes de continuar.",
  410: "La oferta venció.",
  412: "El viaje cambió. Consultá su estado antes de continuar.",
  422: "Los datos no son válidos para el estado actual.",
  429: "Se alcanzó el límite de solicitudes. Esperá antes de volver a consultar.",
};

const mensajesPorCodigo: Record<string, string> = {
  solicitud_no_disponible: "La solicitud ya no está disponible para responder esta oferta.",
  oferta_no_vigente: "La oferta ya no está vigente.",
  M5_NO_CONECTADO: "La conexión con el servicio de ofertas todavía no está autorizada.",
  M6_ROL_NO_AUTORIZADO: "La sesión no tiene el rol requerido para consultar el viaje.",
  OFERTA_NO_PERTENECE: "La oferta no está pendiente para este conductor.",
  VIAJE_DE_OTRO_CONDUCTOR: "El viaje correlacionado pertenece a otro conductor.",
  M6_EMISOR_NO_CONFIGURADO: "Falta configurar la autenticación del servicio de viajes.",
  M6_AUDIENCIA_NO_CONFIGURADA: "La integración con el servicio de viajes todavía no está configurada.",
  M6_EMISOR_INVALIDO: "La sesión no es válida para el servicio de viajes.",
  M6_AUDIENCIA_INVALIDA: "La sesión no está autorizada para el servicio de viajes.",
  RESPUESTA_INCONSISTENTE: "La respuesta del servicio fue inconsistente. Consultá el estado antes de continuar.",
  SESION_REQUERIDA: "La sesión venció. Volvé a iniciar sesión.",
  OFERTA_NO_VERIFICADA: "No existe una oferta aceptada autorizada.",
  VIAJE_NO_AUTORIZADO: "El viaje no corresponde al conductor autenticado.",
  VIAJE_NO_CERRADO: "Podés consultar la disponibilidad cuando el viaje esté completado o cancelado.",
  LIBERACION_NO_VERIFICABLE: "Todavía no podemos confirmar tu disponibilidad. Volvé a verificar; podría haber otro viaje activo.",
  ESTADO_NO_LIBERABLE: "Tu estado actual no permite quedar disponible.",
  VIAJE_NO_CONFIRMADO: "La calificación requiere que el viaje esté completado.",
  CONDUCTOR_NO_HABILITADO: "El conductor debe estar habilitado y tener un vehículo activo aprobado.",
  TRANSICION_INVALIDA: "El estado actual del viaje no permite esta acción.",
  UBICACION_NO_DISPONIBLE: "Se necesita una ubicación válida para finalizar el viaje.",
  MOTIVO_INVALIDO: "Elegí un motivo válido para cancelar el viaje.",
  TRANSICION_NO_CONFIRMADA: "No pudimos confirmar la operación. Consultá el estado del viaje.",
  CALIFICACION_NO_CONFIRMADA: "No pudimos confirmar la calificación. Podés reenviarla.",
  CALIFICACION_DUPLICADA: "Este viaje ya tiene una calificación distinta.",
  CORRELACION_AMBIGUA: "Hay más de un viaje para la misma solicitud.",
  REASON_NOT_ALLOWED: "El motivo de cancelación no está permitido en el estado actual del viaje.",
  IDEMPOTENCY_KEY_REUSED: "La operación ya se envió con otros datos. Consultá el estado del viaje.",
  REQUEST_IN_PROGRESS: "La operación sigue en curso. Consultá el estado antes de continuar.",
};

/** Errores locales: la petición nunca salió, así que no hay efecto incierto en el servicio. */
function noSalioLaPeticion(codigo: string | null): boolean {
  return codigo === "TOKEN_REQUERIDO" || (codigo?.endsWith("_NO_CONFIGURADO") ?? false);
}

export function normalizarError(error: unknown, origen: ErrorIntegracion["modulo"]): ErrorIntegracion {
  const datos = error instanceof Error
    ? error as Error & { status?: number; codigo?: string; motivo?: string; reintentarEnSegundos?: number }
    : undefined;
  const status = typeof datos?.status === "number" && datos.status > 0 ? datos.status : null;
  const codigo = typeof datos?.codigo === "string" && /^[A-Za-z][A-Za-z0-9_-]{0,63}$/.test(datos.codigo)
    ? datos.codigo : null;
  const modulo = codigo === "SESION_REQUERIDA" ? "frontend" :
    codigo === "UBICACION_NO_DISPONIBLE" ? "M3" :
    datos?.name === "ErrorM5" || codigo?.startsWith("M5_") || codigo === "OFERTA_NO_VERIFICADA" ? "M5" :
    datos?.name === "ErrorM6" || codigo?.startsWith("M6_") ||
    codigo === "VIAJE_NO_AUTORIZADO" || codigo === "VIAJE_NO_CONFIRMADO" ? "M6" : origen;
  const reintentarEnSegundos = limitarEspera(datos?.reintentarEnSegundos);
  const timeout = codigo === "TIEMPO_AGOTADO" || status === 408 || status === 504;
  const transicionM3 = modulo === "M3" && codigo === "TRANSICION_INVALIDA"
    ? "El estado actual del conductor no permite este cambio. Para volver a DISPONIBLE desde OCUPADO, confirmá el cierre del viaje en M6."
    : undefined;
  const mensaje = transicionM3 ?? (codigo && Object.hasOwn(mensajesPorCodigo, codigo) ? mensajesPorCodigo[codigo] : undefined)
    ?? (timeout ? `${modulo} no respondió dentro del tiempo límite.` : undefined)
    ?? (status && mensajesPorEstado[status] || `${modulo} no disponible. No se pudo confirmar la operación.`);
  return {
    modulo, status, codigo, mensaje, reintentarEnSegundos,
    ...(modulo === "M5" && typeof datos?.motivo === "string" &&
      /^[a-z_]{1,64}$/.test(datos.motivo) ? { motivo: datos.motivo } : {}),
    incierto: !noSalioLaPeticion(codigo) &&
      (status === null || status >= 500 || timeout || codigo === "REQUEST_IN_PROGRESS"),
  };
}

export function horaDeReintento(vencimiento: number): string {
  return new Date(vencimiento).toLocaleTimeString("es-AR", {
    timeZone: "America/Argentina/Buenos_Aires", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23",
  });
}

/**
 * Quita los nombres internos de los módulos (M1..M9) de los textos que ve el
 * conductor. Los diagnósticos técnicos siguen disponibles en logs/errores.
 */
export function mensajeSinModulos(mensaje: string): string {
  return mensaje
    .replace(/\bM[1-9]\b/g, "el servicio")
    .replace(/\s{2,}/g, " ")
    .trim();
}

export function mensajeErrorIntegracion(error: ErrorIntegracion, vencimiento?: number | null): string {
  if (vencimiento === undefined && error.reintentarEnSegundos !== null) {
    return `${error.mensaje} Esperá ${error.reintentarEnSegundos} segundos antes de volver a intentar.`;
  }

  return vencimiento == null ? error.mensaje :
    `${error.mensaje} Podés volver a intentar a partir de las ${horaDeReintento(vencimiento)}.`;
}
