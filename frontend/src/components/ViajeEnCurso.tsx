"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import {
  calcularVencimientoReintento,
  mensajeErrorIntegracion,
  mensajeSinModulos,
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
import type { UbicacionConductor, UbicacionConductorRequest } from "../lib/tipos";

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

export interface ViajeEnCursoProps {
  viaje?: ViajeDetalle | null;
  cargando?: boolean;
  error?: string | null;
  avisoM6?: string | null;
  estadoM3?: string | null;
  inicioSinQr?: boolean;
  quedarDisponibleReal?: () => Promise<{ liberado: boolean; motivo?: string }>;
  ubicacion?: UbicacionConductor | null;
  finalizarViaje?: FinalizarViajeFn;
  consultarEstadoReal?: () => Promise<ResultadoAccionViaje>;
  registrarLlegada?: () => Promise<ResultadoAccionViaje>;
  iniciarViajeReal?: (verificationToken: string) => Promise<ResultadoAccionViaje>;
  cancelarViajeReal?: (motivo: string) => Promise<ResultadoAccionViaje>;
  completarViajeReal?: (coordenadas: UbicacionConductorRequest) => Promise<ResultadoAccionViaje>;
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
  avisoM6 = null,
  estadoM3 = null,
  inicioSinQr = false,
  quedarDisponibleReal,
  ubicacion,
  finalizarViaje,
  consultarEstadoReal,
  registrarLlegada,
  iniciarViajeReal,
  cancelarViajeReal,
  completarViajeReal,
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

  useEffect(() => {
    const timers = [
      [bloqueoAccionHasta, setBloqueoAccionHasta],
      [bloqueoCalificacionHasta, setBloqueoCalificacionHasta],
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
  }, [bloqueoAccionHasta, bloqueoCalificacionHasta]);
  const [etapaDemo, setEtapaDemo] = useState<EtapaViajeDemo>(etapaInicial);
  const [pasajeroSubio, setPasajeroSubio] = useState(false);
  const accionEnCurso = useRef(false);
  const [motivo, setMotivo] = useState("");
  const [codigoQr, setCodigoQr] = useState("");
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
  const [disponibilidadManual, setDisponibilidadManual] = useState<{
    liberado: boolean;
    motivo?: string;
  } | null>(null);

  if (cargando) {
    return <EstadoCarga mensaje="Cargando viaje en curso..." />;
  }

  if (error) {
    return <EstadoError mensaje={mensajeSinModulos(error)} />;
  }

  if (!viaje) {
    return <EstadoVacio mensaje="Sin viaje en curso" />;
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
  const disponibilidadCierre =
    confirmacion?.disponibilidad ??
    disponibilidadManual ??
    (estadoM3 === "DISPONIBLE" ? { liberado: true } : null);
  const etapaActual = (estadoM6 ? etiquetasEstadoViajeM6[estadoM6] : undefined) ?? (esViajeReal
    ? "Sin confirmar"
    : etapaDemoTexto[etapaDemo]);
  const viajeTerminado =
    modoSimulado && (etapaDemo === "completado" || etapaDemo === "cancelado");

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
    } catch {
      setErrorFinalizar("No pudimos consultar el estado del viaje. Volvé a consultar antes de operar.");
    } finally {
      consultaEnCurso.current = false;
      setConsultando(false);
    }
  }

  async function enviarAccionReal(accion: () => Promise<ResultadoAccionViaje>) {
    if (accionEnCurso.current || requiereConsulta || consultaEnCurso.current || bloqueoAccionHasta !== null) return;
    accionEnCurso.current = true;
    setFinalizando(true);
    setErrorFinalizar(null);

    try {
      const resultado = await accion();
      if (!resultado.ok) {
        const fallo = resultado.error;
        const vence = calcularVencimientoReintento(fallo?.reintentarEnSegundos);
        setErrorFinalizar(fallo ? mensajeErrorIntegracion(fallo, vence) : resultado.mensaje);
        setBloqueoAccionHasta(vence);
        // Estos errores se generan antes de enviar la acción a M6.
        setRequiereConsulta(Boolean(fallo &&
          fallo.codigo !== "UBICACION_NO_DISPONIBLE" && fallo.codigo !== "MOTIVO_INVALIDO" &&
          (fallo.incierto || fallo.status === 412 || fallo.status === 409 ||
            fallo.codigo === "IDEMPOTENCY_KEY_REUSED")
        ));
        return;
      }
      setEstadoRecuperado(undefined);
      setConfirmacion(resultado);
      if (resultado.estado === "DRIVER_ARRIVED") router.refresh();
    } catch {
      setRequiereConsulta(true);
      setErrorFinalizar("No se pudo confirmar la acción. Actualizá la página y verificá el estado del viaje.");
    } finally {
      accionEnCurso.current = false;
      setFinalizando(false);
    }
  }

  function handleCompletarViajeReal() {
    const puedeFinalizar =
      estadoM6 === "IN_PROGRESS" ||
      (inicioSinQr &&
        (estadoM6 === "PENDING_ARRIVAL" || estadoM6 === "DRIVER_ARRIVED"));
    if (!puedeFinalizar || !completarViajeReal) return;

    void enviarAccionReal(async () => {
      const coordenadas = await new Promise<UbicacionConductorRequest | null>((resolve) => {
        if (!navigator.geolocation) {
          resolve(null);
          return;
        }
        navigator.geolocation.getCurrentPosition(
          ({ coords }) => resolve({ latitud: coords.latitude, longitud: coords.longitude }),
          () => resolve(null),
          { maximumAge: 0, timeout: 10_000 },
        );
      });
      if (!coordenadas) {
        return { ok: false, mensaje: "No se pudo obtener la ubicación del dispositivo. Revisá los permisos de ubicación e intentá de nuevo." };
      }
      return completarViajeReal(coordenadas);
    });
  }

  async function handleQuedarDisponible() {
    if (!quedarDisponibleReal || finalizando) return;
    setFinalizando(true);
    setErrorFinalizar(null);
    try {
      const resultado = await quedarDisponibleReal();
      setDisponibilidadManual(resultado);
      if (resultado.liberado) {
        router.refresh();
      } else {
        setErrorFinalizar(
          `No se pudo liberar la disponibilidad: ${
            resultado.motivo ?? "no se pudo confirmar el cambio"
          }`,
        );
      }
    } catch {
      setErrorFinalizar("No pudimos actualizar tu disponibilidad.");
    } finally {
      setFinalizando(false);
    }
  }

  function handleRegistrarLlegada() {
    if (modoSimulado && etapaDemo === "aceptado" && !finalizando) {
      setEtapaDemo("llegada");
    } else if (estadoM6 === "PENDING_ARRIVAL" && registrarLlegada) {
      void enviarAccionReal(registrarLlegada);
    }
  }

  function handleIniciarViaje() {
    if (modoSimulado && etapaDemo === "llegada" && !finalizando) {
      setEtapaDemo("en_curso");
      setPasajeroSubio(false);
    }
  }

  function handleIniciarViajeReal(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault();
    if (
      estadoM6 !== "DRIVER_ARRIVED" ||
      !iniciarViajeReal ||
      !codigoQr.trim()
    ) {
      return;
    }
    void enviarAccionReal(() => iniciarViajeReal(codigoQr.trim()));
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
      const msg =
        err instanceof Error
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
      const msg =
        err instanceof Error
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

      <section className={styles.tarjetaDetalle}>
        <p className={styles.pasajeroTexto}>
          <strong>Pasajero:</strong> {pasajero}
        </p>
        <p className={styles.rutaTexto}>
          Origen: {origen} → Destino: {destino}
        </p>
      </section>

      {ubicacion !== undefined && <UbicacionActual ubicacion={ubicacion} />}

      <div className={styles.indicadorPaso} role="status">
        Estado del viaje: {etapaActual}
      </div>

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
        <p role="alert">
          {mensajeSinModulos(
            avisoM6 ?? "No pudimos actualizar el estado del viaje.",
          )}
        </p>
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
              if (motivo) void enviarAccionReal(() => cancelarViajeReal(motivo));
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
                <form onSubmit={handleIniciarViajeReal}>
                  <label>
                    Código QR del pasajero
                    <input
                      value={codigoQr}
                      onChange={(evento) => setCodigoQr(evento.target.value)}
                      disabled={finalizando}
                      autoComplete="off"
                      required
                    />
                  </label>
                  <button
                    type="submit"
                    className={styles.btnDemo}
                    disabled={bloqueadaAccionReal || !iniciarViajeReal || !codigoQr.trim()}
                    aria-busy={finalizando}
                  >
                    {finalizando ? "Iniciando viaje..." : "Iniciar viaje"}
                  </button>
                </form>
              )}
              <p className={styles.notaInfo}>
                {inicioSinQr
                  ? "Podés cerrar el viaje directamente cuando termine el recorrido."
                  : "El pasajero muestra el código QR y se valida antes de iniciar el viaje. Si el pasajero no se presenta, podés cancelar el viaje."}
              </p>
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
          {cierreM6 && (
            <p role="alert">
              {disponibilidadCierre && !disponibilidadCierre.liberado
                ? "Viaje finalizado. No pudimos actualizar tu disponibilidad automáticamente."
                : "Viaje finalizado."}
            </p>
          )}
          {cierreM6 && estadoM3 === "OCUPADO" && !disponibilidadCierre?.liberado && quedarDisponibleReal && (
            <button
              type="button"
              className={styles.btnDemo}
              disabled={finalizando}
              onClick={() => void handleQuedarDisponible()}
            >
              {finalizando ? "Actualizando disponibilidad..." : "Quedar disponible"}
            </button>
          )}
          {cierreM6 && (
            <button
              type="button"
              className={styles.btnCancelar}
              onClick={() => router.push("/solicitudes")}
            >
              Volver a solicitudes
            </button>
          )}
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

      {mostrarCalificacion && (
        <section className={styles.calificacion} aria-label="Calificación del cliente">
          {calificacionEnviada ? (
            <p className={styles.confirmacionCalificacion} role="status">
              Gracias por calificar al cliente.
            </p>
          ) : (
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
                      onClick={() => router.push("/solicitudes")}
                      disabled={enviandoCalificacion}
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
          )}
        </section>
      )}
    </div>
  );
}
