import React from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { obtenerUbicacion } from "../../lib/api";
import { NOMBRE_COOKIE_SESION, leerSesion } from "../../lib/sesion";
import { MOCK_UBICACION } from "../../mocks/conductor.mock";
import { UbicacionActual } from "../../components/UbicacionActual";
import { PantallaConductor } from "../../components/PantallaConductor";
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
    const sesion = leerSesion(token);

    if (!token || !sesion) {
      redirect("/login");
    }

    try {
      ubicacion = await obtenerUbicacion(sesion.idConductor, { token });
    } catch (err: unknown) {
      error = err instanceof Error ? err.message : String(err);
    }
  }

  return (
    <PantallaConductor
      titulo="Ubicación del Conductor"
      descripcion="Consultá la última ubicación informada."
    >
      {error ? (
        <p role="alert">No se pudo cargar la ubicación: {error}</p>
      ) : (
        <UbicacionActual ubicacion={ubicacion} />
      )}
    </PantallaConductor>
  );
}
