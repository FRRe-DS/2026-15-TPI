"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  calcularVencimientoReintento,
  mensajeErrorIntegracion,
  mensajeSinModulos,
  type ErrorIntegracion,
} from "../lib/errorIntegracion";
import type {
  EstadoConductorRequest,
  EstadoOperativo,
  EstadoSolicitud,
  CalificacionClienteRequest,
  DatosCalificacionCliente,
  ResultadoCalificacionCliente,
  Solicitud,
} from "../lib/tipos";
import { EstadoCarga, EstadoError, EstadoVacio } from "./estados/estados";
import styles from "./ViajeEnCurso.module.css";
import { idCorto } from "../lib/ids";
import { esEstadoViajeM6, etiquetasEstadoViajeM6, motivosCancelacionConductor, puedeCancelarViajeM6, type ResultadoAccionViaje } from "../lib/accionesViaje";
import type { EstadoViajeM6 } from "../lib/api.m6";
import { UbicacionActual } from "./UbicacionActual";
import { IlustracionRecorrido } from "./IlustracionRecorrido";
import { Aviso } from "./Aviso";
import type { UbicacionConductor } from "../lib/tipos";

export interface ViajeInfo {
  estado_m6?: EstadoViajeM6;
  id?: string | null;
  id_viaje?: string | null;
  id_solicitud?: string | null;
  id_cliente?: string | null;
  id_conductor?: string;
  estado?: EstadoOperativo | EstadoSolicitud;
  pasajero?: string;
  origen?: string;
  destino?: string;
  tarifa?: string | number;
}

export type ViajeDetalle = ViajeInfo | Solicitud;

export type EtapaViajeDemo =
  | "aceptado"
  | "llegada"
  | "en_curso"
  | "completado"
  | "cancelado";

export type FinalizarViajeFn = (
  cambios?: EstadoConductorRequest,
) => Promise<unknown> | unknown;

export type CalificarClienteFn = (
  calificacion: CalificacionClienteRequest,
) => Promise<unknown> | unknown;

type AccionIdempotente = "llegada" | "iniciar" | "cancelar" | "finalizar";

/** Hitos que se dibujan en la línea de tiempo del viaje real. */
const HITOS = ["Ir a buscar", "Punto de encuentro", "Trayecto", "Destino"];

const HITO_POR_ESTADO: Partial<Record<EstadoViajeM6, number>> = {
  PENDING_ARRIVAL: 0,
  DRIVER_ARRIVED: 1,
  IN_PROGRESS: 2,
  COMPLETED: HITOS.length,
};

/** Posición del auto en la imagen del recorrido para cada hito. */
const AVANCE_POR_HITO = [0.08, 0.22, 0.62, 0.95, 0.95];

const HITO_DEMO: Record<EtapaViajeDemo, number> = {
  aceptado: 0,
  llegada: 1,
  en_curso: 2,
  completado: 3,
  cancelado: 0,
};

/** Clave estable para un intento lógico; el servidor la usa para deduplicar. */
function nuevaClaveIdempotencia(accion: AccionIdempotente): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `m6-${accion}-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

export type ResultadoLiberacionConductor =
  | { ok: true }
  | { ok: false; error: ErrorIntegracion };

export interface ViajeEnCursoProps {
  viaje?: ViajeDetalle | null;
  cargando?: boolean;
  error?: string | null;
  inicioSinQr?: boolean;
  ubicacion?: UbicacionConductor | null;
  finalizarViaje?: FinalizarViajeFn;
  consultarEstadoReal?: () => Promise<ResultadoAccionViaje>;
  registrarLlegada?: (idempotencyKey: string) => Promise<ResultadoAccionViaje>;
  cancelarViajeReal?: (motivo: string, idempotencyKey: string) => Promise<ResultadoAccionViaje>;
  liberarConductorReal?: () => Promise<ResultadoLiberacionConductor>;
  completarViajeReal?: (idempotencyKey: string) => Promise<ResultadoAccionViaje>;
  /** Solo demo sin QR: inicia el viaje para ver el recorrido antes de cerrarlo. */
  iniciarViajeReal?: (idempotencyKey: string) => Promise<ResultadoAccionViaje>;
  calificarCliente?: CalificarClienteFn;
  calificarClienteReal?: (datos: DatosCalificacionCliente) => Promise<ResultadoCalificacionCliente>;
  onFinalizado?: () => void;
  modoSimulado: boolean;
  etapaInicial?: EtapaViajeDemo;
}

export function ViajeEnCurso({
  viaje,
  cargando = false,
  error = null,
  inicioSinQr = false,
  ubicacion,
  finalizarViaje,
  consultarEstadoReal,
  registrarLlegada,
  cancelarViajeReal,
  liberarConductorReal,
  completarViajeReal,
  iniciarViajeReal,
  calificarCliente,
  calificarClienteReal,
  onFinalizado,
  modoSimulado,
  etapaInicial = "aceptado",
}: ViajeEnCursoProps) {
  const router = useRouter();
  const [consultando, setConsultando] = useState(false);
  const consultaEnCurso = useRef(false);
  const [estadoRecuperado, setEstadoRecuperado] = useState<EstadoViajeM6>();
  const [requiereConsulta, setRequiereConsulta] = useState(false);
  const [bloqueoAccionHasta, setBloqueoAccionHasta] = useState<number | null>(null);
  const [bloqueoCalificacionHasta, setBloqueoCalificacionHasta] = useState<number | null>(null);

  const [bloqueoLiberacionHasta, setBloqueoLiberacionHasta] = useState<number | null>(null);
  const [liberando, setLiberando] = useState(false);
  const liberacionEnCurso = useRef(false);
  const [liberado, setLiberado] = useState(false);
  const [errorLiberacion, setErrorLiberacion] = useState<string | null>(null);

  useEffect(() => {
    const timers = [
      [bloqueoAccionHasta, setBloqueoAccionHasta],
      [bloqueoCalificacionHasta, setBloqueoCalificacionHasta],
      [bloqueoLiberacionHasta, setBloqueoLiberacionHasta],
    ] as const;
    const pendientes = timers.flatMap(([hasta, limpiar]) => {
      if (hasta === null) return [];
      const programar = (): ReturnType<typeof setTimeout> =>
        setTimeout(() => {
          if (Date.now() >= hasta) limpiar(null);
          else temporizador = programar();
        }, Math.min(2_147_483_647, Math.max(0, hasta - Date.now())));
      let temporizador = programar();
      return [() => clearTimeout(temporizador)];
    });
    return () => pendientes.forEach((cancelar) => cancelar());
  }, [bloqueoAccionHasta, bloqueoCalificacionHasta, bloqueoLiberacionHasta]);
  const [etapaDemo, setEtapaDemo] = useState<EtapaViajeDemo>(etapaInicial);
  const [pasajeroSubio, setPasajeroSubio] = useState(false);
  const accionEnCurso = useRef(false);
  /**
   * #163.6: una clave por intento lógico. Se reutiliza mientras el resultado
   * siga incierto y se descarta cuando hay un resultado definitivo. Nunca se
   * deriva del cuerpo (ni del `verificationToken` ni de las coordenadas).
   */
  const clavesIdempotencia = useRef<Record<AccionIdempotente, string | null>>({
    llegada: null,
    iniciar: null,
    cancelar: null,
    finalizar: null,
  });
  const [motivo, setMotivo] = useState("");
  const [confirmacion, setConfirmacion] = useState<Extract<ResultadoAccionViaje, { ok: true }> | null>(null);
  const [finalizando, setFinalizando] = useState(false);
  const [errorFinalizar, setErrorFinalizar] = useState<string | null>(null);
  const [puntaje, setPuntaje] = useState<number | null>(null);
  const [comentario, setComentario] = useState("");
  const envioCalificacionEnCurso = useRef(false);
  const [calificacionIncierta, setCalificacionIncierta] = useState(false);
  const [conflictoCalificacion, setConflictoCalificacion] = useState(false);
  const [enviandoCalificacion, setEnviandoCalificacion] = useState(false);
  const [errorCalificacion, setErrorCalificacion] = useState<string | null>(null);
  const [calificacionEnviada, setCalificacionEnviada] = useState(false);

  if (cargando) {
    return <EstadoCarga mensaje="Cargando viaje en curso..." />;
  }

  if (error) {
    return <EstadoError mensaje={mensajeSinModulos(error)} />;
  }

  if (!viaje) {
    return <EstadoVacio mensaje="Sin viaje en curso" />;
  }

  // Viaje cerrado y con la disponibilidad confirmada: la pantalla vuelve al inicio.
  if (liberado) {
    return (
      <div className={styles.contenedor}>
        <EstadoVacio mensaje="Sin viaje en curso" />
        <Link className={styles.btnDemo} href="/solicitudes">
          Ver pedidos
        </Link>
        <Aviso mensaje={calificacionEnviada ? "Gracias por calificar al cliente." : "Ya podés recibir otro viaje."} />
      </div>
    );
  }

  const idViaje = viaje.id_viaje ?? viaje.id;
  const idCliente =
    "id_cliente" in viaje && typeof viaje.id_cliente === "string"
      ? viaje.id_cliente
      : undefined;
  const pasajero = ("pasajero" in viaje && viaje.pasajero) || "Pasajero asignado";
  const origen = ("origen" in viaje && viaje.origen) || "Origen asignado";
  const destino = ("destino" in viaje && viaje.destino) || "Destino asignado";
  const tarifa = "tarifa" in viaje && viaje.tarifa ? String(viaje.tarifa) : null;

  const etapaDemoTexto: Record<EtapaViajeDemo, string> = {
    aceptado: "Oferta aceptada",
    llegada: "Llegada registrada",
    en_curso: "Viaje en curso",
    completado: "Viaje completado",
    cancelado: "Viaje cancelado",
  };
  const estadoConsultado = estadoRecuperado ?? ("estado_m6" in viaje ? viaje.estado_m6 : undefined);
  const esViajeReal = !modoSimulado;
  const estadoM6 = esViajeReal && esEstadoViajeM6(estadoConsultado)
    ? confirmacion && (
        confirmacion.estado === "COMPLETED" ||
        confirmacion.estado === "CANCELLED" ||
        (estadoConsultado === "PENDING_ARRIVAL" && confirmacion.estado === "DRIVER_ARRIVED") ||
        (estadoConsultado === "DRIVER_ARRIVED" && confirmacion.estado === "IN_PROGRESS")
      )
      ? confirmacion.estado
      : estadoConsultado
    : undefined;
  const bloqueadaAccionReal = finalizando || consultando || requiereConsulta || bloqueoAccionHasta !== null;
  const cierreM6 = estadoM6 === "COMPLETED" || estadoM6 === "CANCELLED";
  const etapaActual = (estadoM6 ? etiquetasEstadoViajeM6[estadoM6] : undefined) ?? (esViajeReal
    ? "Sin confirmar"
    : etapaDemoTexto[etapaDemo]);
  const viajeTerminado =
    modoSimulado && (etapaDemo === "completado" || etapaDemo === "cancelado");

  const hitoReal = estadoM6 ? HITO_POR_ESTADO[estadoM6] : undefined;
  const hitoDibujado = esViajeReal ? hitoReal ?? 0 : HITO_DEMO[etapaDemo];

  async function consultarEstado() {
    if (!consultarEstadoReal || consultaEnCurso.current || accionEnCurso.current || bloqueoAccionHasta !== null) return;
    consultaEnCurso.current = true;
    setConsultando(true);
    setRequiereConsulta(true);
    try {
      const resultado = await consultarEstadoReal();
      if (!resultado.ok) {
        const fallo = resultado.error;
        const vence = calcularVencimientoReintento(fallo?.reintentarEnSegundos);
        setErrorFinalizar(fallo ? mensajeErrorIntegracion(fallo, vence) : resultado.mensaje);
        setBloqueoAccionHasta(vence);
        return;
      }
      if (!esEstadoViajeM6(resultado.estado)) {
        setErrorFinalizar("No pudimos actualizar el estado del viaje.");
        return;
      }
      setEstadoRecuperado(resultado.estado);
      setConfirmacion(null);
      setErrorFinalizar(null);
      setRequiereConsulta(false);
      // La consulta ya dio un estado definitivo: el próximo intento es nuevo.
      clavesIdempotencia.current = { llegada: null, iniciar: null, cancelar: null, finalizar: null };
    } catch {
      setErrorFinalizar("No pudimos consultar el estado del viaje. Volvé a consultar antes de operar.");
    } finally {
      consultaEnCurso.current = false;
      setConsultando(false);
    }
  }

  function claveDeAccion(accion: AccionIdempotente): string {
    const existente = clavesIdempotencia.current[accion];
    if (existente) return existente;
    const nueva = nuevaClaveIdempotencia(accion);
    clavesIdempotencia.current[accion] = nueva;
    return nueva;
  }

  function limpiarClave(accion: AccionIdempotente): void {
    clavesIdempotencia.current[accion] = null;
  }

  async function enviarAccionReal(
    tipo: AccionIdempotente,
    accion: (idempotencyKey: string) => Promise<ResultadoAccionViaje>,
  ) {
    if (accionEnCurso.current || requiereConsulta || consultaEnCurso.current || bloqueoAccionHasta !== null) return;
    accionEnCurso.current = true;
    setFinalizando(true);
    setErrorFinalizar(null);

    try {
      const resultado = await accion(claveDeAccion(tipo));
      if (!resultado.ok) {
        const fallo = resultado.error;
        const vence = calcularVencimientoReintento(fallo?.reintentarEnSegundos);
        setErrorFinalizar(fallo ? mensajeErrorIntegracion(fallo, vence) : resultado.mensaje);
        setBloqueoAccionHasta(vence);
        // Estos errores se generan antes de enviar la acción a M6.
        const incierto = Boolean(fallo &&
          fallo.codigo !== "UBICACION_NO_DISPONIBLE" && fallo.codigo !== "MOTIVO_INVALIDO" &&
          (fallo.incierto || fallo.status === 412 || fallo.status === 409 ||
            fallo.codigo === "IDEMPOTENCY_KEY_REUSED")
        );
        // Solo se descarta la clave cuando el resultado es definitivo.
        if (!incierto) limpiarClave(tipo);
        setRequiereConsulta(incierto);
        return;
      }
      limpiarClave(tipo);
      setEstadoRecuperado(undefined);
      setConfirmacion(resultado);
      if (resultado.estado === "DRIVER_ARRIVED" || resultado.estado === "IN_PROGRESS") router.refresh();
    } catch {
      // Resultado incierto: se conserva la clave para el reintento.
      setRequiereConsulta(true);
      setErrorFinalizar("No se pudo confirmar la acción. Actualizá la página y verificá el estado del viaje.");
    } finally {
      accionEnCurso.current = false;
      setFinalizando(false);
    }
  }

  async function handleLiberarConductor() {
    if (!cierreM6 || !liberarConductorReal || liberado || liberacionEnCurso.current ||
      bloqueoLiberacionHasta !== null) return;

    liberacionEnCurso.current = true;
    setLiberando(true);
    setErrorLiberacion(null);
    try {
      const resultado = await liberarConductorReal();
      if (resultado.ok) {
        setLiberado(true);
        // Actualiza el estado que muestra la cabecera.
        router.refresh();
      } else {
        const vence = calcularVencimientoReintento(resultado.error.reintentarEnSegundos);
        setErrorLiberacion(mensajeErrorIntegracion(resultado.error, vence));
        setBloqueoLiberacionHasta(vence);
      }
    } catch {
      setErrorLiberacion("No se pudo confirmar tu disponibilidad. Podés volver a intentar.");
    } finally {
      liberacionEnCurso.current = false;
      setLiberando(false);
    }
  }

  function handleCompletarViajeReal() {
    const puedeFinalizar =
      estadoM6 === "IN_PROGRESS" ||
      (inicioSinQr &&
        (estadoM6 === "PENDING_ARRIVAL" || estadoM6 === "DRIVER_ARRIVED"));
    if (!puedeFinalizar || !completarViajeReal) return;

    // #163.5: el servidor toma la última ubicación de M3; el navegador ya no
    // envía coordenadas.
    void enviarAccionReal("finalizar", (clave) => completarViajeReal(clave));
  }

  function handleRegistrarLlegada() {
    if (modoSimulado && etapaDemo === "aceptado" && !finalizando) {
      setEtapaDemo("llegada");
    } else if (estadoM6 === "PENDING_ARRIVAL" && registrarLlegada) {
      void enviarAccionReal("llegada", (clave) => registrarLlegada(clave));
    }
  }

  function handleIniciarViaje() {
    if (modoSimulado && etapaDemo === "llegada" && !finalizando) {
      setEtapaDemo("en_curso");
      setPasajeroSubio(false);
    }
  }

  function handlePasajeroSubio() {
    setPasajeroSubio(true);
  }

  async function handleFinalizarViaje() {
    if (
      !pasajeroSubio ||
      finalizando ||
      etapaDemo !== "en_curso"
    ) {
      return;
    }
    setFinalizando(true);
    setErrorFinalizar(null);

    try {
      if (finalizarViaje) {
        await finalizarViaje({ estado: "DISPONIBLE" });
      }
      setEtapaDemo("completado");
      onFinalizado?.();
    } catch (err: unknown) {
      // #163.10: en el flujo real integrado no se muestra el mensaje interno.
      const msg =
        !esViajeReal && err instanceof Error
          ? err.message
          : "Error al finalizar el viaje. Intente nuevamente.";
      setErrorFinalizar(msg);
    } finally {
      setFinalizando(false);
    }
  }

  async function handleCancelarViaje() {
    if (
      !modoSimulado ||
      finalizando ||
      etapaDemo === "completado" ||
      etapaDemo === "cancelado"
    ) {
      return;
    }
    setFinalizando(true);
    setErrorFinalizar(null);

    try {
      await finalizarViaje?.({ estado: "DISPONIBLE" });
      setEtapaDemo("cancelado");
      onFinalizado?.();
    } catch (err: unknown) {
      // #163.10: en el flujo real integrado no se muestra el mensaje interno.
      const msg =
        !esViajeReal && err instanceof Error
          ? err.message
          : "Error al cancelar el viaje. Intente nuevamente.";
      setErrorFinalizar(msg);
    } finally {
      setFinalizando(false);
    }
  }

  const mostrarCalificacion = (modoSimulado && etapaDemo === "completado") ||
    estadoM6 === "COMPLETED";
  const formularioDisponible = modoSimulado
    ? Boolean(idViaje && idCliente && calificarCliente)
    : Boolean(calificarClienteReal);

  async function handleEnviarCalificacion(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (
      !mostrarCalificacion || !formularioDisponible || puntaje === null ||
      envioCalificacionEnCurso.current || calificacionEnviada || conflictoCalificacion || bloqueoCalificacionHasta !== null
    ) return;

    envioCalificacionEnCurso.current = true;
    setEnviandoCalificacion(true);
    setErrorCalificacion(null);
    try {
      const texto = comentario.trim();
      if (Array.from(texto).length > 500) {
        setErrorCalificacion("El comentario no puede superar 500 caracteres.");
        return;
      }
      const datos = { puntaje_cli: puntaje, ...(texto ? { comentario_cli: texto } : {}) };
      if (modoSimulado && calificarCliente && idViaje && idCliente) {
        await calificarCliente({ ...datos, id_viaje: idViaje, id_cliente: idCliente });
        router.push("/solicitudes");
      } else if (calificarClienteReal) {
        const resultado = await calificarClienteReal(datos);
        if (!resultado.ok) {
          const vence = calcularVencimientoReintento(resultado.error.reintentarEnSegundos);
          setErrorCalificacion(mensajeErrorIntegracion(resultado.error, vence));
          setConflictoCalificacion(resultado.conflicto);
          if (resultado.error.modulo === "M3" && resultado.error.incierto) {
            setCalificacionIncierta(true);
          }
          setBloqueoCalificacionHasta(vence);
          return;
        }
      }
      setCalificacionEnviada(true);
      if (!modoSimulado) await handleLiberarConductor();
    } catch (error) {
      if (!modoSimulado) setCalificacionIncierta(true);
      setErrorCalificacion(modoSimulado && error instanceof Error
        ? error.message
        : "No se pudo confirmar la calificación. Podés reenviar la misma calificación.");
    } finally {
      envioCalificacionEnCurso.current = false;
      setEnviandoCalificacion(false);
    }
  }

  return (
    <div className={styles.contenedor}>
      <header className={styles.encabezado}>
        <div>
          <h2 className={styles.tripId}>Viaje #{idViaje ? idCorto(idViaje) : ""}</h2>
          {tarifa && (
            <div className={styles.tarifa}>Tarifa pactada: $ {tarifa}</div>
          )}
        </div>
        <span className={styles.badgeOcupado}>{etapaActual}</span>
      </header>

      <IlustracionRecorrido avance={AVANCE_POR_HITO[hitoDibujado]} compacta />

      {/* M6 no informa el pasajero ni las direcciones: sin datos no hay tarjeta. */}
      {(!esViajeReal || ("pasajero" in viaje && viaje.pasajero) || ("origen" in viaje && viaje.origen)) && (
        <section className={styles.tarjetaDetalle}>
          {(!esViajeReal || ("pasajero" in viaje && viaje.pasajero)) && (
            <p className={styles.pasajeroTexto}>
              <strong>Pasajero:</strong> {pasajero}
            </p>
          )}
          {(!esViajeReal || ("origen" in viaje && viaje.origen)) && (
            <p className={styles.rutaTexto}>
              Origen: {origen} → Destino: {destino}
            </p>
          )}
        </section>
      )}

      {ubicacion !== undefined && <UbicacionActual ubicacion={ubicacion} />}

      <div className={hitoReal === undefined ? styles.indicadorPaso : styles.soloLector} role="status">
        Estado del viaje: {etapaActual}
      </div>

      {hitoReal !== undefined && (
        <ol className={styles.linea} aria-label="Recorrido del viaje">
          {HITOS.map((hito, indice) => (
            <li
              key={hito}
              className={indice < hitoReal ? styles.hitoHecho : indice === hitoReal ? styles.hitoActual : styles.hito}
              aria-current={indice === hitoReal ? "step" : undefined}
            >
              {hito}
            </li>
          ))}
        </ol>
      )}

      {/* Stepper de progresión */}
      {!esViajeReal && <ol className={styles.stepper} aria-label="Progreso del viaje">
        <li
          className={styles.pasoItem}
          aria-label="Paso 1: Conductor en camino al punto de partida"
        >
          <span className={styles.iconoDone}>✓</span>
          <span className={styles.textoDone}>
            1. Conductor en camino al punto de partida
          </span>
        </li>
        <li
          className={styles.pasoItem}
          aria-label="Paso 2: Pasajero a bordo del vehículo"
          aria-current={!pasajeroSubio ? "step" : undefined}
        >
          <span
            className={pasajeroSubio ? styles.iconoDone : styles.iconoActivo}
          >
            {pasajeroSubio ? "✓" : "2"}
          </span>
          <span
            className={pasajeroSubio ? styles.textoDone : styles.textoActivo}
          >
            2. Pasajero a bordo del vehículo
          </span>
        </li>
        <li
          className={styles.pasoItem}
          aria-label="Paso 3: Viaje hacia el destino final"
          aria-current={pasajeroSubio ? "step" : undefined}
        >
          <span
            className={
              pasajeroSubio ? styles.iconoActivo : styles.iconoPendiente
            }
          >
            3
          </span>
          <span
            className={
              pasajeroSubio ? styles.textoActivo : styles.textoPendiente
            }
          >
            3. Viaje hacia el destino final
          </span>
        </li>
      </ol>}

      {errorFinalizar && !cierreM6 && (
        <div role="alert" className={styles.errorAlert}>
          {mensajeSinModulos(errorFinalizar)}
        </div>
      )}

      {esViajeReal && !estadoM6 && (
        <p role="alert">No pudimos actualizar el estado del viaje.</p>
      )}

      {esViajeReal && !cierreM6 && (errorFinalizar || !estadoM6) && (
        <button
          type="button"
          className={styles.btnDemo}
          disabled={!consultarEstadoReal || finalizando || consultando || bloqueoAccionHasta !== null}
          onClick={consultarEstado}
        >
          Actualizar estado
        </button>
      )}

      {estadoM6 && (
        <div className={styles.acciones}>
          {estadoM6 === "PENDING_ARRIVAL" && (
            <>
              <button
                type="button"
                className={styles.btnDemo}
                onClick={handleRegistrarLlegada}
                disabled={bloqueadaAccionReal || !registrarLlegada}
                aria-busy={finalizando}
              >
                {finalizando ? "Registrando llegada..." : "Registrar llegada"}
              </button>
              {inicioSinQr && (
                <button
                  type="button"
                  className={styles.btnFinalizar}
                  onClick={handleCompletarViajeReal}
                  disabled={bloqueadaAccionReal || !completarViajeReal}
                  aria-busy={finalizando}
                >
                  {finalizando ? "Finalizando viaje..." : "Finalizar viaje"}
                </button>
              )}
            </>
          )}
          {puedeCancelarViajeM6(estadoM6) && cancelarViajeReal && (
            <form onSubmit={(evento) => {
              evento.preventDefault();
              if (motivo) void enviarAccionReal("cancelar", (clave) => cancelarViajeReal(motivo, clave));
            }}>
              <label>
                Motivo de cancelación
                <select value={motivo} onChange={(evento) => setMotivo(evento.target.value)} disabled={finalizando} required>
                  <option value="">Elegí un motivo</option>
                  {motivosCancelacionConductor
                    .filter(({ valor }) => valor !== "CLIENT_NO_SHOW" || estadoM6 === "DRIVER_ARRIVED")
                    .map(({ valor, etiqueta }) => <option key={valor} value={valor}>{etiqueta}</option>)}
                </select>
              </label>
              <button type="submit" className={styles.btnCancelar} disabled={bloqueadaAccionReal || !motivo}>
                Cancelar viaje
              </button>
            </form>
          )}
          {estadoM6 === "DRIVER_ARRIVED" && (
            <>
              {inicioSinQr && iniciarViajeReal && (
                <button
                  type="button"
                  className={styles.btnDemo}
                  onClick={() => void enviarAccionReal("iniciar", (clave) => iniciarViajeReal(clave))}
                  disabled={bloqueadaAccionReal}
                >
                  Iniciar viaje
                </button>
              )}
              {inicioSinQr ? (
                <button
                  type="button"
                  className={styles.btnFinalizar}
                  onClick={handleCompletarViajeReal}
                  disabled={bloqueadaAccionReal || !completarViajeReal}
                  aria-busy={finalizando}
                >
                  {finalizando ? "Finalizando viaje..." : "Finalizar viaje"}
                </button>
              ) : (
                <p className={styles.notaInfo}>
                  El inicio del viaje todavía no está disponible en la app.
                  Si el pasajero no se presenta, podés cancelar el viaje.
                </p>
              )}
              <button type="button" className={styles.btnDemo} disabled={!consultarEstadoReal || finalizando || consultando || bloqueoAccionHasta !== null} onClick={consultarEstado}>
                Actualizar estado
              </button>
            </>
          )}
          {estadoM6 === "IN_PROGRESS" && (
            <button
              type="button"
              className={styles.btnFinalizar}
              disabled={bloqueadaAccionReal || !completarViajeReal}
              onClick={handleCompletarViajeReal}
            >
              Finalizar viaje
            </button>
          )}
          {finalizando && <p role="status">Procesando acción del viaje…</p>}
        </div>
      )}

      {!esViajeReal && !viajeTerminado && (
        <>
          <div className={styles.acciones}>
            {etapaDemo === "aceptado" && (
              <button
                type="button"
                className={styles.btnDemo}
                onClick={handleRegistrarLlegada}
                disabled={finalizando}
              >
                Registrar llegada
              </button>
            )}
            {etapaDemo === "llegada" && (
              <button
                type="button"
                className={styles.btnDemo}
                onClick={handleIniciarViaje}
                disabled={finalizando}
              >
                Iniciar viaje
              </button>
            )}
            {etapaDemo === "en_curso" && (
              <>
                <button
                  type="button"
                  className={styles.btnSubio}
                  onClick={handlePasajeroSubio}
                  disabled={pasajeroSubio || finalizando}
                  aria-label="Pasajero subió"
                >
                  Pasajero subió{pasajeroSubio ? " ✓" : ""}
                </button>
                <button
                  type="button"
                  className={styles.btnFinalizar}
                  onClick={handleFinalizarViaje}
                  disabled={!pasajeroSubio || finalizando}
                  aria-busy={finalizando}
                  aria-label="Finalizar viaje"
                >
                  {finalizando ? "Finalizando viaje..." : "Finalizar viaje"}
                </button>
              </>
            )}
            <button
              type="button"
              className={styles.btnCancelar}
              onClick={handleCancelarViaje}
              disabled={finalizando}
            >
              Cancelar viaje
            </button>
          </div>

          <p className={styles.notaInfo}>
            Al finalizar el viaje, se solicita el estado DISPONIBLE y se retorna
            a las solicitudes.
          </p>
        </>
      )}

      {mostrarCalificacion && !calificacionEnviada && (
        <section className={styles.calificacion} aria-label="Calificación del cliente">
            <>
              {formularioDisponible ? (
                <form onSubmit={handleEnviarCalificacion}>
                  <h3 className={styles.tituloCalificacion}>
                    Calificá al cliente
                  </h3>
                  <fieldset className={styles.grupoPuntaje} disabled={enviandoCalificacion || conflictoCalificacion || calificacionIncierta}>
                    <legend>Puntaje</legend>
                    {[1, 2, 3, 4, 5].map((valor) => (
                      <label key={valor} className={styles.opcionPuntaje}>
                        <input
                          type="radio"
                          name="puntaje"
                          value={valor}
                          checked={puntaje === valor}
                          onChange={() => setPuntaje(valor)}
                          aria-label={`${valor} estrellas`}
                          required
                        />
                        <span>{valor} ★</span>
                      </label>
                    ))}
                  </fieldset>
                  <label className={styles.etiquetaComentario}>
                    Comentario opcional
                    <textarea
                      value={comentario}
                      onChange={(event) => setComentario(event.target.value)}
                      maxLength={modoSimulado ? 500 : undefined}
                      rows={3}
                      disabled={enviandoCalificacion || conflictoCalificacion || calificacionIncierta}
                    />
                  </label>
                  {errorCalificacion && (
                    <div role="alert" className={styles.errorAlert}>
                      {mensajeSinModulos(errorCalificacion)}
                    </div>
                  )}
                  <div className={styles.accionesCalificacion}>
                    <button
                      type="submit"
                      className={styles.btnFinalizar}
                      disabled={puntaje === null || enviandoCalificacion || conflictoCalificacion || bloqueoCalificacionHasta !== null}
                      aria-busy={enviandoCalificacion}
                    >
                      {enviandoCalificacion
                        ? "Enviando calificación..."
                        : "Enviar calificación"}
                    </button>
                    <button
                      type="button"
                      className={styles.btnCancelar}
                      onClick={() => {
                        if (esViajeReal && liberarConductorReal) void handleLiberarConductor();
                        else router.push("/solicitudes");
                      }}
                      disabled={enviandoCalificacion || liberando}
                    >
                      Ahora no
                    </button>
                  </div>
                </form>
              ) : (
                <p className={styles.notaInfo} role="status">
                  La calificación no está disponible para este viaje.
                </p>
              )}
            </>
        </section>
      )}
      {calificacionEnviada && <Aviso mensaje="Gracias por calificar al cliente." />}

      {/* Tras calificar la verificación es automática; el botón queda para
          cuando no hay calificación posible o la verificación falló. */}
      {cierreM6 && liberarConductorReal && (
        <div className={styles.acciones}>
          {estadoM6 === "CANCELLED" && <p className={styles.notaInfo}>El viaje se canceló.</p>}
          {errorLiberacion && (
            <p className={styles.errorAlert} role="alert">
              {mensajeSinModulos(errorLiberacion)}
            </p>
          )}
          {(estadoM6 === "CANCELLED" || !formularioDisponible || calificacionEnviada ||
            errorLiberacion || liberando) && (
            <button
              type="button"
              className={styles.btnFinalizar}
              disabled={liberando || bloqueoLiberacionHasta !== null}
              aria-busy={liberando}
              onClick={handleLiberarConductor}
            >
              {liberando ? "Volviendo al inicio…" : "Volver al inicio"}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
