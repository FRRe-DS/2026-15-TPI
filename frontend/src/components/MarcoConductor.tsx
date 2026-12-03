import type { ReactNode } from "react";
import { cookies } from "next/headers";
import { obtenerConductor } from "../lib/api";
import { NOMBRE_COOKIE_SESION } from "../lib/sesion";
import { verificarSesion } from "../lib/sesion-verificada";
import { MOCK_ESTADOS_CONDUCTOR } from "../mocks/conductor.mock";
import { MOCK_CONDUCTORES } from "../mocks/conductores.mock";
import { PanelConductor, type DatosPanel } from "./PanelConductor";

/**
 * Datos de cabecera de la app del conductor. Son solo informativos: si M3 no
 * responde se muestra la navegación igual. La autorización la sigue haciendo
 * cada pantalla.
 */
async function cargarDatos(): Promise<DatosPanel | null> {
  if (process.env.USE_MOCK === "true") {
    const { id_conductor, estado } = MOCK_ESTADOS_CONDUCTOR.CONECTADO;
    const perfil = MOCK_CONDUCTORES.find((c) => c.id === id_conductor);
    return {
      nombre: perfil?.nombre,
      apellido: perfil?.apellido,
      puntaje: perfil?.puntaje_promedio,
      estado,
    };
  }

  const token = (await cookies()).get(NOMBRE_COOKIE_SESION)?.value;
  const sesion = await verificarSesion(token);
  if (!token || !sesion) return null;

  // Una sola lectura: las pantallas se refrescan seguido y M3 limita las
  // peticiones por usuario.
  try {
    const perfil = await obtenerConductor(sesion.idConductor, { token });
    return {
      nombre: perfil?.nombre,
      apellido: perfil?.apellido,
      puntaje: perfil?.puntaje_promedio,
      estado: perfil?.estado,
    };
  } catch {
    return {};
  }
}

export async function MarcoConductor({ children }: { children: ReactNode }) {
  const datos = await cargarDatos();
  // Sin sesión no hay marco: la pantalla redirige al login.
  if (!datos) return <>{children}</>;
  return <PanelConductor {...datos}>{children}</PanelConductor>;
}
