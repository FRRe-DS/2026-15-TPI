"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import type {
  EstadoConductorRequest,
  EstadoOperativo,
  EstadoSolicitud,
  Solicitud,
} from "../lib/tipos";
import { EstadoCarga, EstadoError, EstadoVacio } from "./estados/estados";
import styles from "./ViajeEnCurso.module.css";
import { idCorto } from "../lib/ids";
import { UbicacionActual } from "./UbicacionActual";
import type { UbicacionConductor } from "../lib/tipos";

export interface ViajeInfo {
  id?: string | null;
  id_viaje?: string | null;
  id_solicitud?: string | null;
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

export interface ViajeEnCursoProps {
  viaje?: ViajeDetalle | null;
  cargando?: boolean;
  error?: string | null;
  ubicacion?: UbicacionConductor | null;
  finalizarViaje?: FinalizarViajeFn;
  onFinalizado?: () => void;
  modoSimulado?: boolean;
  etapaInicial?: EtapaViajeDemo;
}

export function ViajeEnCurso({
  viaje,
  cargando = false,
  error = null,
  ubicacion,
  finalizarViaje,
  onFinalizado,
  modoSimulado = false,
  etapaInicial = "aceptado",
}: ViajeEnCursoProps) {
  const router = useRouter();
  const [etapaDemo, setEtapaDemo] = useState<EtapaViajeDemo>(etapaInicial);
  const [pasajeroSubio, setPasajeroSubio] = useState(false);
  const [finalizando, setFinalizando] = useState(false);
  const [errorFinalizar, setErrorFinalizar] = useState<string | null>(null);

  if (cargando) {
    return <EstadoCarga mensaje="Cargando viaje en curso..." />;
  }

  if (error) {
    return <EstadoError mensaje={error} />;
  }

  if (!viaje) {
    return <EstadoVacio mensaje="Sin viaje en curso" />;
  }

  const idViaje = viaje.id_viaje ?? viaje.id;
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
  const etapaActual = modoSimulado ? etapaDemoTexto[etapaDemo] : "OCUPADO";
  const viajeTerminado =
    modoSimulado && (etapaDemo === "completado" || etapaDemo === "cancelado");

  function handleRegistrarLlegada() {
    if (modoSimulado && etapaDemo === "aceptado" && !finalizando) {
      setEtapaDemo("llegada");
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
      (modoSimulado && etapaDemo !== "en_curso")
    ) {
      return;
    }
    setFinalizando(true);
    setErrorFinalizar(null);

    try {
      if (finalizarViaje) {
        await finalizarViaje({ estado: "DISPONIBLE" });
      }
      if (modoSimulado) setEtapaDemo("completado");
      onFinalizado?.();
      router.push("/solicitudes");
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
        {modoSimulado
          ? `Estado del viaje: ${etapaActual}`
          : `Paso actual: ${
              pasajeroSubio
                ? "Viaje hacia el destino final"
                : "Pasajero a bordo del vehículo"
            }`}
      </div>

      {/* Stepper de progresión */}
      <ol className={styles.stepper} aria-label="Progreso del viaje">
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
      </ol>

      {errorFinalizar && (
        <div role="alert" className={styles.errorAlert}>
          {errorFinalizar}
        </div>
      )}

      {!viajeTerminado && (
        <>
          {modoSimulado ? (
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
          ) : (
            <div className={styles.acciones}>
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
            </div>
          )}

          <p className={styles.notaInfo}>
            Al finalizar el viaje, se solicita el estado DISPONIBLE y se retorna
            a las solicitudes.
          </p>
        </>
      )}
    </div>
  );
}
