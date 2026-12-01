import type { ReactNode } from "react";
import styles from "./PantallaConductor.module.css";

interface PantallaConductorProps {
  titulo: string;
  descripcion: string;
  children: ReactNode;
}

export function PantallaConductor({
  titulo,
  descripcion,
  children,
}: PantallaConductorProps) {
  return (
    <main className={styles.escena}>
      <div className={styles.fondoMapa} aria-hidden="true" />
      <div className={styles.contenido}>
        <section className={styles.panel} aria-labelledby="titulo-pantalla">
          <header className={styles.encabezado}>
            <p className={styles.etiqueta}>Espacio del conductor</p>
            <h1 className={styles.titulo} id="titulo-pantalla">
              {titulo}
            </h1>
            <p className={styles.descripcion}>{descripcion}</p>
          </header>
          <div className={styles.cuerpo}>{children}</div>
        </section>
      </div>
    </main>
  );
}
