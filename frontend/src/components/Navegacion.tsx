"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import styles from "./Navegacion.module.css";

const pantallas = [
  { nombre: "Conductores", ruta: "/conductores" },
  { nombre: "Iniciar sesión", ruta: "/login" },
  { nombre: "Estado", ruta: "/estado" },
  { nombre: "Solicitudes", ruta: "/solicitudes" },
  { nombre: "Viaje", ruta: "/viaje" },
  { nombre: "Ubicación", ruta: "/ubicacion" },
];

const rutasFlujoConductor = [
  "/login",
  "/estado",
  "/solicitudes",
  "/viaje",
  "/ubicacion",
];

export function Navegacion() {
  const pathname = usePathname();

  if (
    rutasFlujoConductor.some(
      (ruta) => pathname === ruta || pathname.startsWith(`${ruta}/`),
    )
  ) {
    return null;
  }

  return (
    <nav className={styles.navegacion} aria-label="Navegación principal">
      <ul className={styles.lista}>
        {pantallas.map((pantalla) => (
          <li key={pantalla.ruta}>
            <Link
              className={styles.enlace}
              href={pantalla.ruta}
              aria-current={pathname === pantalla.ruta ? "page" : undefined}
            >
              {pantalla.nombre}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
