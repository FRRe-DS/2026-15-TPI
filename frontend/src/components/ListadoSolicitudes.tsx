"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  calcularVencimientoReintento,
  ErrorApi,
  horaDeReintento,
  MAX_RETRY_AFTER_SEGUNDOS,
  mensajeErrorIntegracion,
  mensajeSinModulos,
  type ErrorIntegracion,
} from "../lib/errorIntegracion";
import type {
  EstadoSolicitud,
  RespuestaOferta,
  RespuestaOfertaRequest,
  RespuestaAccionOferta,
  ResultadoResponderOferta,
  ResultadoConsultaOferta,
  Solicitud,
} from "../lib/tipos";
import { EstadoCarga, EstadoError, EstadoVacio } from "./estados/estados";
import styles from "./ListadoSolicitudes.module.css";
import { idCorto } from "../lib/ids";

export type ResponderSolicitud = (
  oferta_id: string,
  cuerpo: RespuestaOfertaRequest,
) => Promise<RespuestaAccionOferta>;

export type ReintentarActualizacion = (
  oferta_id: string,
  solicitud_id: string,
) => Promise<ResultadoResponderOferta>;

export interface ListadoSolicitudesProps {
  solicitudes?: Solicitud[];
  modoReal?: boolean;
  cargando?: boolean;
  error?: string | null;
  responder?: ResponderSolicitud;
  reintentarActualizacion?: ReintentarActualizacion;
  consultarRespuesta?: (ofertaId: string, solicitudId: string, decision: RespuestaOferta) => Promise<ResultadoConsultaOferta>;
}

const CLASE_ESTADO: Record<EstadoSolicitud, string> = {
  PENDIENTE: styles.pendiente,
  VENCIDA: styles.vencida,
  ACEPTADO: styles.aceptado,
  RECHAZADO: styles.rechazado,
  OCUPADO: styles.ocupado,
};

function segundosRestantes(venceEn: string, ahora: number): number {
  const vencimiento = new Date(venceEn).getTime();
  if (Number.isNaN(vencimiento)) return 0;
  return Math.max(0, Math.ceil((vencimiento - ahora) / 1000));
}

function formatearRestante(segundos: number): string {
  if (segundos <= 0) return "Oferta vencida";

  if (segundos < 60) return `Vence en ${segundos} s`;

  const minutos = Math.floor(segundos / 60);
  const resto = segundos % 60;
  return resto === 0
    ? `Vence en ${minutos} min`
    : `Vence en ${minutos} min ${resto} s`;
}

function mensajeDeError(error: unknown): string {
  if (error instanceof ErrorApi) {
    if (error.status === 410) {
      return "Oferta vencida: ya no se puede responder.";
    }
    if (error.status === 409) {
      return `Conflicto: ${error.message}`;
    }
    return error.message;
  }

  if (error instanceof Error) return error.message;
  return "No se pudo responder la oferta.";
}

function fusionar(
  solicitud: Solicitud,
  resultado: ResultadoResponderOferta,
): Solicitud {
  return {
    ...solicitud,
    ...resultado,
    oferta_id: solicitud.oferta_id,
    solicitud_id: resultado.solicitud_id ?? solicitud.solicitud_id,
    id_conductor: resultado.id_conductor ?? solicitud.id_conductor,
    error_estado: resultado.error_estado ?? null,
  };
}

function claveDecision(solicitud: Solicitud): string {
  return `oferta-pendiente:${solicitud.id_conductor}:${solicitud.oferta_id}`;
}

function leerDecision(solicitud: Solicitud): {
  decisionIncierta: RespuestaOferta | null;
  bloqueoHasta: number | null;
} | null {
  try {
    const valor = sessionStorage.getItem(claveDecision(solicitud));
    if (valor === null) return null;
    const guardado = JSON.parse(valor);
    const decision = guardado.decisionIncierta;
    const decisionIncierta = decision === "aceptado" || decision === "rechazado" ? decision : null;
    const ahora = Date.now();
    // Las entradas anteriores usaban una fecha calculada por el servidor.
    // Se conserva la decisión incierta aunque se descarte ese vencimiento.
    const vence = guardado.bloqueoHasta;
    const bloqueoHasta = guardado.version === 2 && Number.isSafeInteger(vence) &&
      vence > ahora && vence <= ahora + MAX_RETRY_AFTER_SEGUNDOS * 1000 ? vence : null;
    return decisionIncierta || bloqueoHasta !== null ? { decisionIncierta, bloqueoHasta } : null;
  } catch {
    return null;
  }
}

function guardarDecision(
  solicitud: Solicitud,
  decisionIncierta: RespuestaOferta | null,
  bloqueoHasta: number | null = null,
) {
  try {
    if (decisionIncierta === null && bloqueoHasta === null) {
      sessionStorage.removeItem(claveDecision(solicitud));
    } else {
      sessionStorage.setItem(claveDecision(solicitud), JSON.stringify({
        version: 2, decisionIncierta, bloqueoHasta,
      }));
    }
  } catch {
    // El bloqueo en memoria sigue activo cuando el navegador restringe el almacenamiento.
  }
}

const falloSinConfirmacion: ErrorIntegracion = {
  modulo: "frontend",
  status: null,
  codigo: null,
  mensaje: "No se pudo confirmar la respuesta de la oferta.",
  reintentarEnSegundos: null,
  incierto: true,
};

export function ListadoSolicitudes({
  solicitudes = [],
  cargando = false,
  error = null,
  modoReal = false,
  responder,
  reintentarActualizacion,
  consultarRespuesta,
}: ListadoSolicitudesProps) {
  const router = useRouter();
  const [ahora, setAhora] = useState(() => Date.now());
  const [respondiendo, setRespondiendo] = useState<string | null>(null);
  const [reintentando, setReintentando] = useState<string | null>(null);
  const envioEnCurso = useRef(false);
  const [fallos, setFallos] = useState<Record<string, {
    fallo: ErrorIntegracion;
    decisionIncierta: RespuestaOferta | null;
    bloqueoHasta: number | null;
  }>>({});
  const [fallosEstado, setFallosEstado] = useState<Record<string, { modulo: ErrorIntegracion["modulo"]; bloqueoHasta: number | null }>>({});
  const consultaEnCurso = useRef(false);
  const [consultando, setConsultando] = useState(false);
  const [errores, setErrores] = useState<Record<string, string>>({});
  const [respuestas, setRespuestas] = useState<Record<string, Solicitud>>({});

  useEffect(() => {
    setAhora(Date.now());
    const intervalo = window.setInterval(() => setAhora(Date.now()), 1000);
    return () => window.clearInterval(intervalo);
  }, []);

  useEffect(() => {
    if (!modoReal) return;
    const guardadas = solicitudes.flatMap((solicitud) => {
      const guardada = leerDecision(solicitud);
      if (!guardada) return [];
      const fallo = guardada.decisionIncierta ? falloSinConfirmacion : {
        ...falloSinConfirmacion, modulo: "M5" as const,
        mensaje: "El servicio indicó una espera antes de responder la oferta.", incierto: false,
      };
      return [[solicitud.oferta_id, { ...guardada, fallo }] as const];
    });
    if (guardadas.length) {
      setFallos((previas) => ({ ...Object.fromEntries(guardadas), ...previas }));
    }
  }, [modoReal, solicitudes]);

  if (cargando) {
    return <EstadoCarga mensaje="Cargando ofertas..." />;
  }

  if (error) {
    return (
      <EstadoError mensaje={`No se pudieron cargar las ofertas: ${error}`} />
    );
  }

  if (solicitudes.length === 0) {
    return <EstadoVacio mensaje="No hay ofertas" />;
  }

  function limpiarError(oferta_id: string) {
    setErrores((anteriores) => {
      const siguientes = { ...anteriores };
      delete siguientes[oferta_id];
      return siguientes;
    });
  }

  async function responderOferta(
    solicitud: Solicitud,
    respuesta: RespuestaOferta,
  ) {
    const anterior = fallos[solicitud.oferta_id];
    if (!responder || envioEnCurso.current || anterior?.decisionIncierta ||
      (modoReal && leerDecision(solicitud)) ||
      (anterior?.bloqueoHasta ?? 0) > Date.now()) return;

    const cuerpo: RespuestaOfertaRequest = {
      solicitud_id: solicitud.solicitud_id,
      oferta_id: solicitud.oferta_id,
      id_conductor: solicitud.id_conductor,
      respuesta,
    };

    envioEnCurso.current = true;
    if (modoReal) guardarDecision(solicitud, respuesta);
    setRespondiendo(solicitud.oferta_id);
    limpiarError(solicitud.oferta_id);
    setFallos((previos) => {
      const siguientes = { ...previos };
      delete siguientes[solicitud.oferta_id];
      return siguientes;
    });

    try {
      const resultado = await responder(solicitud.oferta_id, cuerpo);
      if ("fallo" in resultado) {
        const bloqueoHasta = calcularVencimientoReintento(resultado.fallo.reintentarEnSegundos);
        if (modoReal) guardarDecision(solicitud, resultado.decisionIncierta, bloqueoHasta);
        setFallos((previos) => ({ ...previos, [solicitud.oferta_id]: { ...resultado, bloqueoHasta } }));
        return;
      }
      if (modoReal) guardarDecision(solicitud, null);
      if (resultado.falloEstado) {
        const falloEstado = resultado.falloEstado;
        const bloqueoHasta = calcularVencimientoReintento(falloEstado.reintentarEnSegundos);
        setFallosEstado((previos) => ({
          ...previos, [solicitud.oferta_id]: { modulo: falloEstado.modulo, bloqueoHasta },
        }));
      }
      const actualizada = fusionar(solicitud, resultado);
      setRespuestas((anteriores) => ({
        ...anteriores,
        [solicitud.oferta_id]: actualizada,
      }));

      if (
        !actualizada.error_estado &&
        (actualizada.estado === "ACEPTADO" || actualizada.estado === "OCUPADO")
      ) {
        router.push(`/viaje?oferta=${encodeURIComponent(solicitud.oferta_id)}`);
      }
    } catch (err: unknown) {
      if (modoReal) {
        setFallos((previos) => ({
          ...previos,
          [solicitud.oferta_id]: {
            fallo: falloSinConfirmacion,
            decisionIncierta: respuesta,
            bloqueoHasta: null,
          },
        }));
      }
      setErrores((anteriores) => ({
        ...anteriores,
        [solicitud.oferta_id]: modoReal ? "No se pudo confirmar la respuesta de la oferta." : mensajeDeError(err),
      }));
    } finally {
      envioEnCurso.current = false;
      setRespondiendo(null);
    }
  }

  async function verificarRespuesta(solicitud: Solicitud) {
    const pendiente = fallos[solicitud.oferta_id];
    if (!consultarRespuesta || !pendiente?.decisionIncierta || consultaEnCurso.current ||
      (pendiente.bloqueoHasta ?? 0) > Date.now()) return;

    consultaEnCurso.current = true;
    setConsultando(true);
    limpiarError(solicitud.oferta_id);
    try {
      const resultado = await consultarRespuesta(
        solicitud.oferta_id, solicitud.solicitud_id, pendiente.decisionIncierta,
      );
      if ("fallo" in resultado) {
        const bloqueoHasta = calcularVencimientoReintento(resultado.fallo.reintentarEnSegundos);
        guardarDecision(solicitud, pendiente.decisionIncierta, bloqueoHasta);
        setFallos((previos) => ({
          ...previos, [solicitud.oferta_id]: { ...pendiente, fallo: resultado.fallo, bloqueoHasta },
        }));
        return;
      }
      guardarDecision(solicitud, null);
      limpiarError(solicitud.oferta_id);
      setRespuestas((previas) => ({
        ...previas,
        [solicitud.oferta_id]: fusionar(solicitud, {
          estado: resultado.estado,
          error_estado: resultado.estado === "ACEPTADO"
            ? "Asignación confirmada por M5. El estado operativo en M3 sigue pendiente de sincronización."
            : null,
        }),
      }));
      setFallos((previos) => {
        const siguientes = { ...previos };
        delete siguientes[solicitud.oferta_id];
        return siguientes;
      });
    } catch {
      setErrores((previos) => ({
        ...previos, [solicitud.oferta_id]: "No se pudo consultar M5. La respuesta sigue sin confirmarse.",
      }));
    } finally {
      consultaEnCurso.current = false;
      setConsultando(false);
    }
  }

  async function reintentar(solicitud: Solicitud) {
    if (!reintentarActualizacion || reintentando !== null ||
      (fallosEstado[solicitud.oferta_id]?.bloqueoHasta ?? 0) > Date.now()) return;

    setReintentando(solicitud.oferta_id);
    limpiarError(solicitud.oferta_id);
    // Mantiene visible el fallo mientras el servidor verifica la aceptación por
    // lectura y reintenta el PATCH a M3. El reintento no vuelve a enviar la decisión.

    try {
      const resultado = await reintentarActualizacion(
        solicitud.oferta_id,
        solicitud.solicitud_id,
      );
      if (resultado.falloEstado) {
        const falloEstado = resultado.falloEstado;
        const bloqueoHasta = calcularVencimientoReintento(falloEstado.reintentarEnSegundos);
        setFallosEstado((previos) => ({
          ...previos, [solicitud.oferta_id]: { modulo: falloEstado.modulo, bloqueoHasta },
        }));
      } else {
        setFallosEstado((previos) => {
          const siguientes = { ...previos };
          delete siguientes[solicitud.oferta_id];
          return siguientes;
        });
      }
      const actualizada = fusionar(solicitud, resultado);
      setRespuestas((anteriores) => ({ ...anteriores, [solicitud.oferta_id]: actualizada }));
      if (!actualizada.error_estado && actualizada.estado === "OCUPADO") {
        router.push(`/viaje?oferta=${encodeURIComponent(solicitud.oferta_id)}`);
      }
    } catch (err: unknown) {
      setErrores((anteriores) => ({
        ...anteriores,
        [solicitud.oferta_id]: mensajeDeError(err),
      }));
    } finally {
      setReintentando(null);
    }
  }

  return (
    <ul className={styles.lista}>
      {solicitudes.map((solicitud) => {
        const actual = respuestas[solicitud.oferta_id] ?? solicitud;
        const restantes = segundosRestantes(actual.vence_en, ahora);
        const vencidaPorTiempo = restantes <= 0;
        const pendiente = actual.estado === "PENDIENTE";
        const estado =
          pendiente && vencidaPorTiempo ? "VENCIDA" : actual.estado;
        const respondiendoEsta = respondiendo === actual.oferta_id;
        const fallo = fallos[actual.oferta_id];
        const esperaIndicada = (fallo?.bloqueoHasta ?? 0) > ahora;
        const decisionIncierta = fallo?.decisionIncierta;
        const esperaM3 = fallosEstado[actual.oferta_id]?.bloqueoHasta;
        const moduloEspera = fallosEstado[actual.oferta_id]?.modulo ?? "M3";
        const reintentandoEsta = reintentando === actual.oferta_id;

        return (
          <li
            key={solicitud.oferta_id}
            className={styles.solicitud}
            aria-label={`Solicitud ${idCorto(actual.oferta_id)}`}
          >
            <div className={styles.encabezado}>
              <h2 className={styles.titulo}>
                Oferta #{idCorto(actual.oferta_id)}
              </h2>
              <span className={`${styles.estado} ${CLASE_ESTADO[estado]}`}>
                {estado}
              </span>
            </div>

            <p className={styles.detalle}>
              Solicitud #{idCorto(actual.solicitud_id)}
            </p>
            <p className={styles.detalle}>
              Tipo de vehículo: {actual.tipo_vehiculo}
            </p>
            <p className={styles.detalle}>
              Conductor: {idCorto(actual.id_conductor)}
            </p>

            {pendiente ? (
              <>
                <p
                  className={
                    vencidaPorTiempo ? styles.contadorVencido : styles.contador
                  }
                  role="timer"
                >
                  {formatearRestante(restantes)}
                </p>
                <div className={styles.acciones}>
                  <button
                    type="button"
                    className={styles.aceptar}
                    aria-label={`Aceptar solicitud ${idCorto(actual.oferta_id)}`}
                    onClick={() => responderOferta(actual, "aceptado")}
                    disabled={vencidaPorTiempo || respondiendoEsta || !responder || esperaIndicada || !!decisionIncierta}
                  >
                    Aceptar
                  </button>
                  <button
                    type="button"
                    className={styles.rechazar}
                    aria-label={`Rechazar solicitud ${idCorto(actual.oferta_id)}`}
                    onClick={() => responderOferta(actual, "rechazado")}
                    disabled={vencidaPorTiempo || respondiendoEsta || !responder || esperaIndicada || !!decisionIncierta}
                  >
                    Rechazar
                  </button>
                </div>
              </>
            ) : (
              actual.hora_rta && (
                <p className={styles.detalle}>
                  Respondida:{" "}
                  {new Date(actual.hora_rta).toLocaleString("es-AR")}
                </p>
              )
            )}

            {actual.error_estado && (
              <p className={styles.errorAccion} role="alert">
                {mensajeSinModulos(actual.error_estado)}
              </p>
            )}

            {decisionIncierta && (
              <button
                type="button"
                className={styles.reintentar}
                disabled={!consultarRespuesta || esperaIndicada || consultando}
                onClick={() => verificarRespuesta(actual)}
              >
                {decisionIncierta === "aceptado" ? "Consultar aceptación" : "Consultar rechazo"}
              </button>
            )}

            {esperaM3 != null && esperaM3 > ahora && (
              <p>La espera hasta las {horaDeReintento(esperaM3)} aplica a la próxima operación.</p>
            )}

            {actual.estado === "ACEPTADO" &&
              actual.error_estado &&
              reintentarActualizacion && (
                <div className={styles.acciones}>
                  <button
                    type="button"
                    className={`${styles.reintentar} ${styles.aceptar}`}
                    aria-label={`Reintentar actualización de la solicitud ${idCorto(actual.oferta_id)}`}
                    onClick={() => reintentar(actual)}
                    disabled={reintentandoEsta || (esperaM3 ?? 0) > ahora}
                  >
                    Reintentar actualización
                  </button>
                </div>
              )}

            {(errores[actual.oferta_id] || fallo) && (
              <p className={styles.errorAccion} role="alert">
                {errores[actual.oferta_id]
                  ? mensajeSinModulos(errores[actual.oferta_id])
                  : fallo &&
                    mensajeSinModulos(
                      mensajeErrorIntegracion(
                        fallo.fallo,
                        esperaIndicada ? fallo.bloqueoHasta : null,
                      ),
                    )}
              </p>
            )}
          </li>
        );
      })}
    </ul>
  );
}
