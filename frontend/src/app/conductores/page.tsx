import React from "react";
import { mensajeErrorIntegracion, normalizarError } from "../../lib/errorIntegracion";
import { listarConductores } from "../../lib/api";
import { ListadoConductores } from "../../components/ListadoConductores";
import { MOCK_CONDUCTORES } from "../../mocks/conductores.mock";
import type { ConductorConUbicacion } from "../../lib/tipos";

export const dynamic = "force-dynamic";

export default async function Page() {
  let conductores: ConductorConUbicacion[] = [];
  let error: string | null = null;

  if (process.env.USE_MOCK === "true") {
    // Modo mock: datos simulados, sin llamar a Keycloak ni a la API
    conductores = MOCK_CONDUCTORES;
  } else {
    try {
      conductores = await listarConductores();
    } catch (err: unknown) {
      error = mensajeErrorIntegracion(normalizarError(err, "M3"));
    }
  }

  return (
    <main style={{ padding: "2rem", fontFamily: "sans-serif" }}>
      <header style={{ marginBottom: "2rem" }}>
        <h1 style={{ fontSize: "1.75rem", fontWeight: "bold" }}>
          Módulo de Conductores - M3
        </h1>
        <p style={{ color: "#666" }}>
          Listado de conductores registrados en la plataforma
        </p>
      </header>
      <ListadoConductores conductores={conductores} error={error} />
    </main>
  );
}
