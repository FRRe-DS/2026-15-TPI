"use client";

import { useEffect, useState, type CSSProperties } from "react";
import { useRouter } from "next/navigation";
import { calcularVencimientoReintento, mensajeErrorIntegracion, normalizarError, type ErrorIntegracion } from "../lib/errorIntegracion";
import type {
  EstadoConductor,
  EstadoOperativo,
  EstadoOperativoPedible,
} from "../lib/tipos";
import { EstadoCarga, EstadoVacio } from "./estados/estados";
import styles from "./ControlEstado.module.css";

export type ResultadoCambiarEstado =
  | { ok: true; estado: EstadoConductor }
  | { ok: false; error: ErrorIntegracion };

export type CambiarEstado = (
  nuevoEstado: EstadoOperativoPedible
) => Promise<ResultadoCambiarEstado>;

export interface ControlEstadoProps {
  estado?: EstadoOperativo | EstadoConductor | null;
  estadoInicial?: EstadoOperativo | EstadoConductor | null;
  cargando?: boolean;
  error?: string | null;
  puntajePromedio?: number | null;
  cantidadCalificaciones?: number;
  errorPuntaje?: string | null;
  cambiarEstado?: CambiarEstado;
}

const ESTADOS_DISPONIBLES_A_PEDIR: EstadoOperativoPedible[] = [
  "DESCONECTADO",
  "CONECTADO",
  "DISPONIBLE",
];

function extraerEstado(
  val: EstadoOperativo | EstadoConductor | null
): EstadoOperativo | null {
  if (!val) return null;
  if (typeof val === "object" && "estado" in val) {
    return val.estado;
  }
  return val as EstadoOperativo;
}

export function ControlEstado({
  estado = null,
  estadoInicial = null,
  cargando = false,
  error = null,
  puntajePromedio,
  cantidadCalificaciones,
  errorPuntaje = null,
  cambiarEstado,
}: ControlEstadoProps) {
  const router = useRouter();
  const estadoDeProp = extraerEstado(estado ?? estadoInicial);
  const [estadoLocal, setEstadoLocal] = useState<EstadoOperativo | null>(null);
  const [prevEstadoProp, setPrevEstadoProp] = useState(estadoDeProp);

  if (estadoDeProp !== prevEstadoProp) {
    setPrevEstadoProp(estadoDeProp);
    setEstadoLocal(null);
  }

  const estadoActual = estadoLocal ?? estadoDeProp;
  const [guardando, setGuardando] = useState(false);
  const [errorLocal, setErrorLocal] = useState<ErrorIntegracion | null>(null);
  const [bloqueoHasta, setBloqueoHasta] = useState<number | null>(null);

  useEffect(() => {
    if (bloqueoHasta === null) return;
    const programar = (): ReturnType<typeof setTimeout> =>
      setTimeout(() => {
        if (Date.now() >= bloqueoHasta) setBloqueoHasta(null);
        else temporizador = programar();
      }, Math.min(2_147_483_647, Math.max(0, bloqueoHasta - Date.now())));
    let temporizador = programar();
    return () => clearTimeout(temporizador);
  }, [bloqueoHasta]);

  if (cargando) {
    return <EstadoCarga mensaje="Cargando estado del conductor..." />;
  }

  const mensajeVisible = errorLocal ? mensajeErrorIntegracion(errorLocal, bloqueoHasta) : error;
  const codigo = errorLocal?.codigo;
  const status = errorLocal?.status;
  const tituloError = codigo && status ? `${codigo} (${status})` :
    codigo || (status ? `Error ${status}` : "Error");
  const mostrarPuntaje =
    puntajePromedio !== undefined ||
    cantidadCalificaciones !== undefined ||
    errorPuntaje !== null;

  if (!estadoActual && !guardando) {
    if (mensajeVisible) {
      return (
        <div role="alert" className={styles.alertaError}>
          <p className={styles.errorTitulo}>{tituloError}</p>
          <p className={styles.errorMensaje}>{mensajeVisible}</p>
        </div>
      );
    }
    return <EstadoVacio mensaje="Sin información del estado del conductor" />;
  }

  async function handleCambiarEstado(nuevoEstado: EstadoOperativoPedible) {
    if (guardando || cargando || bloqueoHasta !== null) return;

    setGuardando(true);
    setErrorLocal(null);

    try {
      if (cambiarEstado) {
        const respuesta = await cambiarEstado(nuevoEstado);
        if (!respuesta.ok) {
          setErrorLocal(respuesta.error);
          setBloqueoHasta(calcularVencimientoReintento(respuesta.error.reintentarEnSegundos));
          return;
        }
        const proximo = respuesta.estado.estado;
        setEstadoLocal(proximo);
        if (proximo === "DISPONIBLE") {
          router.push("/solicitudes");
        }
      } else {
        setEstadoLocal(nuevoEstado);
      }
    } catch (err: unknown) {
      const fallo = normalizarError(err, "M3");
      setErrorLocal(fallo);
      setBloqueoHasta(calcularVencimientoReintento(fallo.reintentarEnSegundos));
    } finally {
      setGuardando(false);
    }
  }

  const claseBadge = estadoActual
    ? styles[estadoActual.toLowerCase()] || ""
    : "";

  return (
    <div className={styles.tarjeta}>
      {mensajeVisible && (
        <div role="alert" className={styles.alertaError}>
          <p className={styles.errorTitulo}>{tituloError}</p>
          <p className={styles.errorMensaje}>{mensajeVisible}</p>
        </div>
      )}

      <div className={styles.seccionEstadoActual}>
        <span className={styles.etiquetaActual}>Estado Operativo Actual</span>
        <span
          className={`${styles.badge} ${claseBadge}`}
          data-testid="estado-actual"
        >
          {estadoActual ?? "DESCONOCIDO"}
        </span>
      </div>

      {mostrarPuntaje && (
        <section
          aria-label="Puntaje del conductor"
          className={styles.seccionPuntaje}
        >
          <span className={styles.etiquetaActual}>Puntaje del conductor</span>
          {errorPuntaje ? (
            <p role="alert" className={styles.mensajePuntaje}>
              No se pudo cargar el puntaje: {errorPuntaje}
            </p>
          ) : cantidadCalificaciones === 0 ||
            (puntajePromedio === null && cantidadCalificaciones === undefined) ? (
            <p className={styles.mensajePuntaje}>Sin calificaciones</p>
          ) : typeof puntajePromedio === "number" ? (
            <p className={styles.mensajePuntaje}>
              <span
                className={styles.estrellas}
                style={{ "--lleno": `${(puntajePromedio / 5) * 100}%` } as CSSProperties}
                aria-hidden="true"
              />
              <strong>{puntajePromedio.toFixed(1)}</strong>
              <span> / 5</span>
              {cantidadCalificaciones !== undefined && (
                <span> ({cantidadCalificaciones} calificaciones)</span>
              )}
            </p>
          ) : (
            <p className={styles.mensajePuntaje}>Puntaje no disponible</p>
          )}
        </section>
      )}

      {guardando && (
        <div
          role="status"
          aria-live="polite"
          className={styles.indicadorGuardando}
        >
          Actualizando estado...
        </div>
      )}

      <div
        className={styles.grupoBotones}
        role="group"
        aria-label="Acciones de cambio de estado"
      >
        {ESTADOS_DISPONIBLES_A_PEDIR.map((opcion) => {
          const esActual = estadoActual === opcion;
          return (
            <button
              key={opcion}
              type="button"
              className={`${styles.botonEstado} ${
                esActual ? styles.botonActivo : ""
              } ${opcion === "DISPONIBLE" ? styles.botonDisponible : ""}`}
              onClick={() => handleCambiarEstado(opcion)}
              disabled={guardando || cargando || bloqueoHasta !== null}
              aria-pressed={esActual}
              aria-label={opcion}
            >
              <span className={styles.nombreOpcion}>{opcion}</span>
              {esActual && <span className={styles.marcaActual}> (Actual)</span>}
            </button>
          );
        })}
      </div>
    </div>
  );
}
