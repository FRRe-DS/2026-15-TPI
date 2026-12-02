export interface ErrorIntegracion {
  modulo: "M3" | "M5" | "M6" | "frontend";
  status: number | null;
  codigo: string | null;
  motivo?: string;
  mensaje: string;
  reintentarDesde: number | null;
  incierto: boolean;
}

export function leerRetryAfter(response: Response): number | undefined {
  if (response.status !== 429 && response.status !== 503) return;
  const valor = response.headers?.get("Retry-After")?.trim();
  if (!valor) return;
  const ahora = Date.now();
  const fecha = /^\d+$/.test(valor) ? ahora + Number(valor) * 1000 : Date.parse(valor);
  if (Number.isSafeInteger(fecha) && Math.abs(fecha) <= 8.64e15) return Math.max(ahora, fecha);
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
  M5_NO_CONECTADO: "La respuesta en M5 sigue pendiente de autorización (T002).",
  M6_ROL_NO_AUTORIZADO: "La sesión debe tener el rol CONDUCTOR para consultar M6.",
  OFERTA_NO_PERTENECE: "La oferta no está pendiente para este conductor.",
  VIAJE_DE_OTRO_CONDUCTOR: "El viaje correlacionado pertenece a otro conductor.",
  M6_EMISOR_NO_CONFIGURADO: "Falta configurar el emisor de Keycloak para M6.",
  M6_AUDIENCIA_NO_CONFIGURADA: "La integración con M6 todavía no tiene una audiencia acordada.",
  M6_EMISOR_INVALIDO: "La sesión no fue emitida por el emisor configurado para M6.",
  M6_AUDIENCIA_INVALIDA: "La sesión no está dirigida a M6.",
  RESPUESTA_INCONSISTENTE: "La respuesta del servicio fue inconsistente. Consultá el estado antes de continuar.",
  SESION_REQUERIDA: "La sesión venció. Volvé a iniciar sesión.",
  OFERTA_NO_VERIFICADA: "No existe una oferta aceptada autorizada.",
  VIAJE_NO_AUTORIZADO: "El viaje no corresponde al conductor autenticado.",
  VIAJE_NO_CONFIRMADO: "La calificación requiere que M6 confirme el viaje como completado.",
  TRANSICION_INVALIDA: "El estado actual de M6 no permite esta acción.",
  UBICACION_NO_DISPONIBLE: "M3 no tiene una ubicación reciente del conductor para finalizar el viaje.",
  MOTIVO_INVALIDO: "Elegí un motivo válido para cancelar el viaje.",
  TRANSICION_NO_CONFIRMADA: "M6 devolvió una confirmación inconsistente. Consultá el estado del viaje.",
  CALIFICACION_NO_CONFIRMADA: "M3 devolvió una calificación inconsistente. Podés reenviar la misma calificación.",
  CALIFICACION_DUPLICADA: "Este viaje ya tiene una calificación distinta.",
  CORRELACION_AMBIGUA: "M6 devolvió más de un viaje para la misma solicitud.",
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
    ? error as Error & { status?: number; codigo?: string; motivo?: string; reintentarDesde?: number }
    : undefined;
  const status = typeof datos?.status === "number" && datos.status > 0 ? datos.status : null;
  const codigo = typeof datos?.codigo === "string" && /^[A-Za-z][A-Za-z0-9_-]{0,63}$/.test(datos.codigo)
    ? datos.codigo : null;
  const modulo = codigo === "SESION_REQUERIDA" || codigo === "UBICACION_NO_DISPONIBLE" ? "frontend" :
    datos?.name === "ErrorM5" || codigo?.startsWith("M5_") || codigo === "OFERTA_NO_VERIFICADA" ? "M5" :
    datos?.name === "ErrorM6" || codigo?.startsWith("M6_") ||
    codigo === "VIAJE_NO_AUTORIZADO" || codigo === "VIAJE_NO_CONFIRMADO" ? "M6" : origen;
  const reintentarDesde = datos?.reintentarDesde ?? null;
  const timeout = codigo === "TIEMPO_AGOTADO" || status === 408 || status === 504;
  const mensaje = (codigo && Object.hasOwn(mensajesPorCodigo, codigo) ? mensajesPorCodigo[codigo] : undefined)
    ?? (timeout ? `${modulo} no respondió dentro del tiempo límite.` : undefined)
    ?? (status && mensajesPorEstado[status] || `${modulo} no disponible. No se pudo confirmar la operación.`);
  return {
    modulo, status, codigo, mensaje, reintentarDesde,
    ...(modulo === "M5" && typeof datos?.motivo === "string" &&
      /^[a-z_]{1,64}$/.test(datos.motivo) ? { motivo: datos.motivo } : {}),
    incierto: !noSalioLaPeticion(codigo) &&
      (status === null || status >= 500 || timeout || codigo === "REQUEST_IN_PROGRESS"),
  };
}

export function mensajeErrorIntegracion(error: ErrorIntegracion): string {
  return error.reintentarDesde === null ? error.mensaje :
    `${error.mensaje} Podés volver a intentar a partir de las ${new Date(error.reintentarDesde).toLocaleTimeString("es-AR", {
      timeZone: "America/Argentina/Buenos_Aires", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23",
    })}.`;
}
