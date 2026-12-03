"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import type { EstadoOperativo } from "../lib/tipos";
import { Icono, type NombreIcono } from "./Iconos";
import { useOfertasPendientes } from "./useOfertasPendientes";
import styles from "./PanelConductor.module.css";

export interface DatosPanel {
  nombre?: string;
  apellido?: string;
  puntaje?: number | null;
  estado?: EstadoOperativo;
}

const SECCIONES: { nombre: string; ruta: string; icono: NombreIcono }[] = [
  { nombre: "Inicio", ruta: "/estado", icono: "inicio" },
  { nombre: "Pedidos", ruta: "/solicitudes", icono: "pedidos" },
  { nombre: "Viaje", ruta: "/viaje", icono: "auto" },
  { nombre: "Ubicación", ruta: "/ubicacion", icono: "pin" },
];

const ETIQUETA_ESTADO: Record<EstadoOperativo, string> = {
  DESCONECTADO: "Sin conexión",
  CONECTADO: "En línea",
  DISPONIBLE: "Recibiendo pedidos",
  OCUPADO: "En viaje",
};

export function PanelConductor({
  nombre,
  apellido,
  puntaje,
  estado,
  children,
}: DatosPanel & { children: ReactNode }) {
  const ruta = usePathname();
  const router = useRouter();
  const [abierto, setAbierto] = useState(false);
  const [saliendo, setSaliendo] = useState(false);
  const [errorSalida, setErrorSalida] = useState(false);
  const botonCerrar = useRef<HTMLButtonElement>(null);
  // En Pedidos la propia pantalla ya se actualiza: no se consulta dos veces.
  const ofertas = useOfertasPendientes(ruta !== "/solicitudes");
  const hayPedido = ofertas.length > 0;

  const nombreCompleto = [nombre, apellido].filter(Boolean).join(" ") || "Conductor";
  const iniciales =
    [nombre, apellido].map((parte) => parte?.charAt(0) ?? "").join("").toUpperCase() || "C";

  useEffect(() => {
    if (!abierto) return;
    botonCerrar.current?.focus();
    const alTeclear = (evento: KeyboardEvent) => {
      if (evento.key === "Escape") setAbierto(false);
    };
    window.addEventListener("keydown", alTeclear);
    return () => window.removeEventListener("keydown", alTeclear);
  }, [abierto]);

  async function cerrarSesion() {
    setSaliendo(true);
    setErrorSalida(false);
    try {
      const respuesta = await fetch("/api/sesion", { method: "DELETE" });
      if (!respuesta.ok) throw new Error("No se pudo cerrar la sesión");
      router.replace("/login");
      router.refresh();
    } catch {
      setErrorSalida(true);
      setSaliendo(false);
    }
  }

  return (
    <div className={styles.app}>
      <header className={styles.barraSuperior}>
        <button
          type="button"
          className={styles.perfil}
          onClick={() => setAbierto(true)}
          aria-label="Abrir menú"
          aria-expanded={abierto}
        >
          <span className={styles.avatar} aria-hidden="true">{iniciales}</span>
          <span className={styles.saludo}>
            <span className={styles.nombre}>{nombreCompleto}</span>
            <span className={styles.subnombre}>
              {estado && <span className={`${styles.punto} ${styles[estado] ?? ""}`} />}
              {estado ? ETIQUETA_ESTADO[estado] : "Bienvenido"}
            </span>
          </span>
          <span className={styles.botonMenu} aria-hidden="true">
            <Icono nombre="menu" />
          </span>
        </button>
      </header>

      {hayPedido && (
        <div className={styles.notificacion} role="status">
          <Icono nombre="pedidos" />
          <span>
            <strong>¡Tenés un pedido nuevo!</strong>
            <small>Vence en pocos segundos</small>
          </span>
          <Link href="/solicitudes" className={styles.verPedido}>Ver</Link>
        </div>
      )}

      <div className={styles.contenido}>{children}</div>

      <nav className={styles.barraInferior} aria-label="Secciones del conductor">
        {SECCIONES.map((seccion) => (
          <Link
            key={seccion.ruta}
            href={seccion.ruta}
            className={
              hayPedido && seccion.ruta === "/solicitudes"
                ? `${styles.pestania} ${styles.titila}`
                : styles.pestania
            }
            aria-current={ruta === seccion.ruta ? "page" : undefined}
          >
            <Icono nombre={seccion.icono} />
            <span>{seccion.nombre}</span>
          </Link>
        ))}
      </nav>

      {abierto && (
        <div className={styles.capa}>
          <div className={styles.velo} onClick={() => setAbierto(false)} data-testid="velo" />
          <aside className={styles.panel} role="dialog" aria-modal="true" aria-label="Menú del conductor">
            <button
              ref={botonCerrar}
              type="button"
              className={styles.cerrar}
              onClick={() => setAbierto(false)}
              aria-label="Cerrar menú"
            >
              <Icono nombre="cerrar" />
            </button>

            <div className={styles.ficha}>
              <span className={`${styles.avatar} ${styles.avatarGrande}`} aria-hidden="true">{iniciales}</span>
              <p className={styles.fichaNombre}>{nombreCompleto}</p>
              {typeof puntaje === "number" && (
                <p className={styles.fichaPuntaje}>★ {puntaje.toFixed(1)}</p>
              )}
            </div>

            <ul className={styles.menu}>
              {SECCIONES.map((seccion) => (
                <li key={seccion.ruta}>
                  <Link
                    href={seccion.ruta}
                    className={styles.opcion}
                    aria-current={ruta === seccion.ruta ? "page" : undefined}
                    onClick={() => setAbierto(false)}
                  >
                    <Icono nombre={seccion.icono} />
                    {seccion.nombre}
                  </Link>
                </li>
              ))}
            </ul>

            <div className={styles.pie}>
              {estado === "DISPONIBLE" && (
                <p className={styles.aviso}>
                  Seguís disponible aunque cierres sesión. Para dejar de recibir pedidos, desconectate antes.
                </p>
              )}
              {errorSalida && (
                <p className={styles.errorSalida} role="alert">No se pudo cerrar la sesión. Intentá de nuevo.</p>
              )}
              <button
                type="button"
                className={styles.salir}
                onClick={cerrarSesion}
                disabled={saliendo}
                aria-busy={saliendo}
              >
                <Icono nombre="salir" />
                Cerrar sesión
              </button>
            </div>
          </aside>
        </div>
      )}
    </div>
  );
}
