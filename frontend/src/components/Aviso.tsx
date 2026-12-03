"use client";

import { useEffect, useState } from "react";
import styles from "./Aviso.module.css";

export const DURACION_AVISO_MS = 5000;

/** Mensaje breve al pie de la pantalla: se va solo o se cierra a mano. */
export function Aviso({ mensaje }: { mensaje: string }) {
  const [visible, setVisible] = useState(true);

  useEffect(() => {
    const temporizador = setTimeout(() => setVisible(false), DURACION_AVISO_MS);
    return () => clearTimeout(temporizador);
  }, []);

  if (!visible) return null;

  return (
    <div className={styles.aviso}>
      <p role="status">{mensaje}</p>
      <button type="button" onClick={() => setVisible(false)} aria-label="Cerrar aviso">
        ×
      </button>
    </div>
  );
}
