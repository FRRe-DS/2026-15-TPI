import React from "react";
import Link from "next/link";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { ErrorApi, actualizarEstado, listarSolicitudes } from "../../lib/api";
import { responderOferta, type CuerpoRespuestaOferta } from "../../lib/api.m5";
import { obtenerCredencialM5 } from "../../lib/credencialM5";
import { NOMBRE_COOKIE_SESION, leerSesion } from "../../lib/sesion";
import { MOCK_SOLICITUDES } from "../../mocks/conductor.mock";
import { ListadoSolicitudes } from "../../components/ListadoSolicitudes";
import type {
  RespuestaOfertaRequest,
  ResultadoResponderOferta,
  Solicitud,
} from "../../lib/tipos";

export const dynamic = "force-dynamic";

function mensajeDe(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function aCuerpoM5(
  oferta_id: string,
  cuerpo: RespuestaOfertaRequest,
  conductor_id: string,
): CuerpoRespuestaOferta {
  return {
    solicitud_id: cuerpo.solicitud_id,
    oferta_id,
    conductor_id,
    respuesta: cuerpo.respuesta,
  };
}

function mensajeErrorM3(error: unknown): string {
  return `Asignación confirmada por M5. El estado operativo en M3 sigue pendiente de sincronización: ${mensajeDe(error)}`;
}

function usaMocks(): boolean {
  return process.env.USE_MOCK === "true";
}

async function responderMock(
  oferta_id: string,
  cuerpo: RespuestaOfertaRequest,
): Promise<ResultadoResponderOferta> {
  const solicitud = MOCK_SOLICITUDES.find(
    (item) => item.oferta_id === oferta_id || item.id === oferta_id,
  );
  if (!solicitud) {
    throw new ErrorApi(404, "No encontramos la oferta.", "OFERTA_NO_ENCONTRADA");
  }
  if (solicitud.estado !== "PENDIENTE") {
    throw new ErrorApi(
      409,
      "La oferta ya fue respondida.",
      "OFERTA_YA_RESPONDIDA",
    );
  }
  if (new Date(solicitud.vence_en).getTime() <= Date.now()) {
    throw new ErrorApi(410, "La oferta venció.", "OFERTA_VENCIDA");
  }

  const estado = cuerpo.respuesta === "aceptado" ? "ACEPTADO" : "RECHAZADO";
  return {
    oferta_id,
    solicitud_id: solicitud.solicitud_id,
    id_conductor: solicitud.id_conductor,
    estado,
    respuesta: cuerpo.respuesta,
    hora_rta: new Date().toISOString(),
  };
}

async function responder(
  oferta_id: string,
  cuerpo: RespuestaOfertaRequest,
): Promise<ResultadoResponderOferta> {
  "use server";

  if (usaMocks()) {
    return responderMock(oferta_id, cuerpo);
  }

  const token = (await cookies()).get(NOMBRE_COOKIE_SESION)?.value;
  const sesion = leerSesion(token);
  if (!token || !sesion) {
    redirect("/login");
  }

  const credencialM5 = await obtenerCredencialM5();

  await responderOferta(
    aCuerpoM5(oferta_id, cuerpo, sesion.idConductor),
    credencialM5,
  );

  const base = {
    oferta_id,
    solicitud_id: cuerpo.solicitud_id,
    id_conductor: sesion.idConductor,
    respuesta: cuerpo.respuesta,
  };

  if (cuerpo.respuesta === "rechazado") {
    return { ...base, estado: "RECHAZADO" };
  }

  try {
    await actualizarEstado(sesion.idConductor, { estado: "OCUPADO" }, { token });
    return { ...base, estado: "OCUPADO" };
  } catch (err: unknown) {
    // M5 ya conservó la asignación. M3 no debe mostrarse como OCUPADO: el
    // estado operativo sigue pendiente y se puede reintentar la sincronización.
    return {
      ...base,
      estado: "ACEPTADO",
      error_estado: mensajeErrorM3(err),
    };
  }
}

async function reintentarActualizacion(
  oferta_id: string,
  solicitud_id: string,
): Promise<ResultadoResponderOferta> {
  "use server";

  if (usaMocks()) {
    return {
      oferta_id,
      solicitud_id,
      estado: "OCUPADO",
      error_estado: null,
    };
  }

  const token = (await cookies()).get(NOMBRE_COOKIE_SESION)?.value;
  const sesion = leerSesion(token);
  if (!token || !sesion) {
    redirect("/login");
  }

  // El POST de aceptación de M5 no sirve como consulta: puede crear una nueva
  // aceptación y `repetida` no acredita que la asignación siga vigente. Hasta
  // contar con una verificación autorizada y una recuperación segura, el
  // reintento real queda bloqueado incluso si T002 se resuelve.
  throw new ErrorApi(
    501,
    "El reintento de sincronización con M3 está bloqueado hasta contar con una verificación autorizada de la asignación vigente y una estrategia segura de recuperación.",
    "REINTENTO_NO_HABILITADO",
  );
}

export default async function Page() {
  let solicitudes: Solicitud[] = [];
  let error: string | null = null;

  if (usaMocks()) {
    // La UI vuelve a evaluar `vence_en` con su reloj y deshabilita la oferta
    // cuando expires; aquí solo se filtran las no pendientes.
    solicitudes = MOCK_SOLICITUDES.filter(
      (solicitud) => solicitud.estado === "PENDIENTE",
    );
  } else {
    const token = (await cookies()).get(NOMBRE_COOKIE_SESION)?.value;
    const sesion = leerSesion(token);

    if (!token || !sesion) {
      redirect("/login");
    }

    try {
      solicitudes = await listarSolicitudes(sesion.idConductor, { token });
    } catch (err: unknown) {
      error = err instanceof Error ? err.message : String(err);
    }
  }

  return (
    <main style={{ padding: "2rem", fontFamily: "sans-serif" }}>
      <header style={{ marginBottom: "2rem" }}>
        <h1 style={{ fontSize: "1.75rem", fontWeight: "bold" }}>
          Pedidos entrantes
        </h1>
        <p style={{ color: "#666" }}>
          Revisá tus solicitudes y aceptá o rechazá las que están pendientes
        </p>
        <p style={{ marginTop: "1rem" }}>
          Para dejar de recibir solicitudes,{" "}
          <Link
            href="/estado"
            style={{
              color: "var(--color-primary, #1e3a8a)",
              fontWeight: 600,
            }}
          >
            cambiá tu estado
          </Link>
          .
        </p>
      </header>
      <ListadoSolicitudes
        solicitudes={solicitudes}
        error={error}
        responder={responder}
        reintentarActualizacion={reintentarActualizacion}
      />
    </main>
  );
}
