import React from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import {
  ErrorApi,
  actualizarEstado,
  obtenerConductor,
  obtenerEstado,
} from "../../lib/api";
import { NOMBRE_COOKIE_SESION, leerSesion } from "../../lib/sesion";
import { MOCK_ESTADOS_CONDUCTOR } from "../../mocks/conductor.mock";
import { MOCK_CONDUCTORES } from "../../mocks/conductores.mock";
import { ControlEstado } from "../../components/ControlEstado";
import type {
  ConductorConUbicacion,
  EstadoConductor,
  EstadoOperativoPedible,
} from "../../lib/tipos";

export const dynamic = "force-dynamic";

function usaMocks(): boolean {
  return process.env.USE_MOCK === "true";
}

let mockEstadoActual: EstadoConductor = {
  ...MOCK_ESTADOS_CONDUCTOR.CONECTADO,
};

async function cambiarEstadoMock(
  nuevoEstado: EstadoOperativoPedible
): Promise<EstadoConductor> {
  if (mockEstadoActual.estado === "OCUPADO" && nuevoEstado === "DISPONIBLE") {
    throw transicionOcupadoADisponible();
  }

  mockEstadoActual = {
    ...mockEstadoActual,
    estado: nuevoEstado,
    actualizado: new Date().toISOString(),
  };
  return mockEstadoActual;
}

function transicionOcupadoADisponible(): ErrorApi {
  return new ErrorApi(
    409,
    "No podés volver a DISPONIBLE desde la pantalla de estado: el cierre del viaje debe confirmarse en M6.",
    "TRANSICION_INVALIDA"
  );
}

async function cambiarEstado(
  nuevoEstado: EstadoOperativoPedible
): Promise<EstadoConductor> {
  "use server";

  if (usaMocks()) {
    return cambiarEstadoMock(nuevoEstado);
  }

  const cookieStore = await cookies();
  const token = cookieStore.get(NOMBRE_COOKIE_SESION)?.value;
  const sesion = leerSesion(token);

  if (!token || !sesion) {
    redirect("/login");
  }

  if (nuevoEstado === "DISPONIBLE") {
    const actual = await obtenerEstado(sesion.idConductor, { token });
    if (actual.estado === "OCUPADO") {
      throw transicionOcupadoADisponible();
    }
  }

  return actualizarEstado(
    sesion.idConductor,
    { estado: nuevoEstado },
    { token }
  );
}

export default async function Page() {
  let estado: EstadoConductor | null = null;
  let error: string | null = null;
  let perfil: ConductorConUbicacion | null = null;
  let errorPuntaje: string | null = null;

  if (usaMocks()) {
    estado = mockEstadoActual;
    perfil =
      MOCK_CONDUCTORES.find(
        (conductor) => conductor.id === mockEstadoActual.id_conductor
      ) ?? null;
  } else {
    const cookieStore = await cookies();
    const token = cookieStore.get(NOMBRE_COOKIE_SESION)?.value;
    const sesion = leerSesion(token);

    if (!token || !sesion) {
      redirect("/login");
    }

    try {
      estado = await obtenerEstado(sesion.idConductor, { token });
    } catch (err: unknown) {
      error = err instanceof Error ? err.message : String(err);
    }

    try {
      perfil = await obtenerConductor(sesion.idConductor, { token });
    } catch (err: unknown) {
      errorPuntaje = err instanceof Error ? err.message : String(err);
    }
  }

  return (
    <main
      style={{
        padding: "2rem",
        fontFamily: "system-ui, -apple-system, sans-serif",
        maxWidth: "600px",
        margin: "0 auto",
      }}
    >
      <header style={{ marginBottom: "2rem" }}>
        <h1
          style={{
            fontSize: "1.75rem",
            fontWeight: "bold",
            margin: "0 0 0.5rem 0",
            color: "var(--color-text-primary, #0f172a)",
          }}
        >
          Estado del Conductor
        </h1>
        <p
          style={{
            color: "var(--color-text-secondary, #64748b)",
            margin: 0,
          }}
        >
          Controlá tu disponibilidad operativa para recibir viajes
        </p>
      </header>
      <ControlEstado
        estado={estado}
        error={error}
        puntajePromedio={perfil?.puntaje_promedio}
        cantidadCalificaciones={perfil?.cantidad_calificaciones}
        errorPuntaje={errorPuntaje}
        cambiarEstado={cambiarEstado}
      />
    </main>
  );
}
