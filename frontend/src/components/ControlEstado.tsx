"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { ErrorApi } from "../lib/api";
import type {
  EstadoConductor,
  EstadoOperativo,
  EstadoOperativoPedible,
} from "../lib/tipos";
import { EstadoCarga, EstadoVacio } from "./estados/estados";
import styles from "./ControlEstado.module.css";

export type CambiarEstado = (
  nuevoEstado: EstadoOperativoPedible
) => Promise<EstadoConductor | void>;

export interface ControlEstadoProps {
  estado?: EstadoOperativo | EstadoConductor | null;
  estadoInicial?: EstadoOperativo | EstadoConductor | null;
  cargando?: boolean;
  error?: string | null;
  puntajePromedio?: number | null;
  cantidadCalificaciones?: number;
  errorPuntaje?: string | null;
  cambiarEstado?: CambiarEstado;
  modoFlujoConductor?: boolean;
}

const ESTADOS_DISPONIBLES_A_PEDIR: EstadoOperativoPedible[] = [
  "DESCONECTADO",
  "CONECTADO",
  "DISPONIBLE",
];

interface InfoError {
  status?: number;
  codigo?: string;
  mensaje: string;
}

function normalizarError(err: unknown): InfoError {
  if (err instanceof ErrorApi) {
    return {
      status: err.status,
      codigo: err.codigo,
      mensaje: err.message,
    };
  }
  if (err instanceof Error) {
    return { mensaje: err.message };
  }
  if (typeof err === "string") {
    return { mensaje: err };
  }
  return { mensaje: "Ocurrió un error inesperado al actualizar el estado." };
}

function extraerEstado(
  val: EstadoOperativo | EstadoConductor | null | undefined | void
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
  modoFlujoConductor = false,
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
  const [errorLocal, setErrorLocal] = useState<InfoError | null>(null);

  if (cargando) {
    return <EstadoCarga mensaje="Cargando estado del conductor..." />;
  }

  const errorVisible = errorLocal ?? (error ? normalizarError(error) : null);
  const mostrarPuntaje =
    puntajePromedio !== undefined ||
    cantidadCalificaciones !== undefined ||
    errorPuntaje !== null;

  if (!estadoActual && !guardando) {
    if (errorVisible) {
      return (
        <div role="alert" className={styles.alertaError}>
          <p className={styles.errorTitulo}>
            {errorVisible.codigo && errorVisible.status
              ? `${errorVisible.codigo} (${errorVisible.status})`
              : errorVisible.codigo ||
                (errorVisible.status ? `Error ${errorVisible.status}` : "Error")}
          </p>
          <p className={styles.errorMensaje}>{errorVisible.mensaje}</p>
        </div>
      );
    }
    return <EstadoVacio mensaje="Sin información del estado del conductor" />;
  }

  async function handleCambiarEstado(nuevoEstado: EstadoOperativoPedible) {
    if (guardando || cargando) return;

    setGuardando(true);
    setErrorLocal(null);

    try {
      if (cambiarEstado) {
        const respuesta = await cambiarEstado(nuevoEstado);
        const proximo = extraerEstado(respuesta) ?? nuevoEstado;
        setEstadoLocal(proximo);
        if (proximo === "DISPONIBLE") {
          router.push("/solicitudes");
        }
      } else {
        setEstadoLocal(nuevoEstado);
      }
    } catch (err: unknown) {
      setErrorLocal(normalizarError(err));
    } finally {
      setGuardando(false);
    }
  }

  const claseBadge = estadoActual
    ? styles[estadoActual.toLowerCase()] || ""
    : "";
  const opcionesEstado = modoFlujoConductor
    ? estadoActual === "DISPONIBLE"
      ? ["DESCONECTADO"] as EstadoOperativoPedible[]
      : estadoActual === "OCUPADO"
        ? []
        : ["DISPONIBLE"] as EstadoOperativoPedible[]
    : ESTADOS_DISPONIBLES_A_PEDIR;

  return (
    <div className={styles.tarjeta}>
      {errorVisible && (
        <div role="alert" className={styles.alertaError}>
          <p className={styles.errorTitulo}>
            {errorVisible.codigo && errorVisible.status
              ? `${errorVisible.codigo} (${errorVisible.status})`
              : errorVisible.codigo ||
                (errorVisible.status ? `Error ${errorVisible.status}` : "Error")}
          </p>
          <p className={styles.errorMensaje}>{errorVisible.mensaje}</p>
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

      {(opcionesEstado.length > 0 ||
        (modoFlujoConductor && estadoActual === "OCUPADO")) && (
        <div
          className={`${styles.grupoBotones} ${
            modoFlujoConductor ? styles.grupoFlujo : ""
          }`}
          role="group"
          aria-label={
            modoFlujoConductor
              ? "Siguiente paso del viaje"
              : "Acciones de cambio de estado"
          }
        >
          {modoFlujoConductor && estadoActual === "OCUPADO" ? (
            <button
              type="button"
              className={`${styles.botonEstado} ${styles.botonDisponible}`}
              onClick={() => router.push("/viaje")}
            >
              Ver viaje en curso
            </button>
          ) : opcionesEstado.map((opcion) => {
          const esActual = estadoActual === opcion;
          const etiqueta = modoFlujoConductor
            ? opcion === "DISPONIBLE"
              ? "Conectarme"
              : "Desconectarme"
            : opcion;
          return (
            <button
              key={opcion}
              type="button"
              className={`${styles.botonEstado} ${
                esActual ? styles.botonActivo : ""
              } ${opcion === "DISPONIBLE" ? styles.botonDisponible : ""}`}
              onClick={() => handleCambiarEstado(opcion)}
              disabled={guardando || cargando}
              aria-pressed={esActual}
              aria-label={etiqueta}
            >
              <span className={styles.nombreOpcion}>{etiqueta}</span>
              {!modoFlujoConductor && esActual && (
                <span className={styles.marcaActual}> (Actual)</span>
              )}
            </button>
          );
          })}
        </div>
      )}
    </div>
  );
}
