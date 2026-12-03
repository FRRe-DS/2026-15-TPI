import React from "react";
import { mensajeErrorIntegracion, normalizarError } from "../../lib/errorIntegracion";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { obtenerUbicacion } from "../../lib/api";
import { NOMBRE_COOKIE_SESION } from "../../lib/sesion";
import { verificarSesion } from "../../lib/sesion-verificada";
import { MOCK_UBICACION } from "../../mocks/conductor.mock";
import { UbicacionActual } from "../../components/UbicacionActual";
import { RefrescoAutomatico } from "../../components/RefrescoAutomatico";
import type { UbicacionConductor } from "../../lib/tipos";

export const dynamic = "force-dynamic";

function usaMocks(): boolean {
  return process.env.USE_MOCK === "true";
}

export default async function Page() {
  let ubicacion: UbicacionConductor | null = null;
  let error: string | null = null;

  if (usaMocks()) {
    ubicacion = MOCK_UBICACION;
  } else {
    const cookieStore = await cookies();
    const token = cookieStore.get(NOMBRE_COOKIE_SESION)?.value;
    const sesion = await verificarSesion(token);

    if (!token || !sesion) {
      redirect("/login");
    }

    try {
      ubicacion = await obtenerUbicacion(sesion.idConductor, { token });
    } catch (err: unknown) {
      error = mensajeErrorIntegracion(normalizarError(err, "M3"));
    }
  }

  return (
    <main className="pantalla">
      <header className="pantallaTitulo">
        <h1>
          Ubicación del Conductor
        </h1>
        <p>
          Consultá la última ubicación informada
        </p>
      </header>
      {error ? (
        <p role="alert">No se pudo cargar la ubicación: {error}</p>
      ) : (
        <UbicacionActual ubicacion={ubicacion} conIlustracion />
      )}
      {!usaMocks() && <RefrescoAutomatico segundos={3} />}
    </main>
  );
}
