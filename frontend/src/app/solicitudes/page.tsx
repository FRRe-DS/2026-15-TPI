import React from "react";
import Link from "next/link";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { ErrorApi, listarSolicitudes } from "../../lib/api";
import { NOMBRE_COOKIE_SESION, leerSesion } from "../../lib/sesion";
import { MOCK_SOLICITUDES } from "../../mocks/conductor.mock";
import { ListadoSolicitudes } from "../../components/ListadoSolicitudes";
import { PantallaConductor } from "../../components/PantallaConductor";
import { guardarEstadoDemo, leerEstadoDemo } from "../../lib/estado-demo";
import type {
  RespuestaOfertaRequest,
  ResultadoResponderOferta,
  Solicitud,
} from "../../lib/tipos";

export const dynamic = "force-dynamic";

type ResponderM5Stub = (
  oferta_id: string,
  cuerpo: RespuestaOfertaRequest,
) => Promise<unknown>;

type ActualizarM3Stub = (
  idConductor: string,
  cambios: { estado: "OCUPADO" },
  opciones: { token: string },
) => Promise<unknown>;

/** Puentes deterministas para T008. No son el cliente M5 de T009 ni la integración real de T011. */
function obtenerStub<T>(nombre: string): T | null {
  const valor = (globalThis as unknown as Record<string, unknown>)[nombre];
  return typeof valor === "function" ? (valor as T) : null;
}

function mensajeDe(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function usaMocks(): boolean {
  return process.env.USE_MOCK === "true";
}

async function responderMock(
  oferta_id: string,
  cuerpo: RespuestaOfertaRequest,
): Promise<ResultadoResponderOferta> {
  const estadoDemo = await leerEstadoDemo();
  if (estadoDemo.estado !== "DISPONIBLE") {
    throw new ErrorApi(
      409,
      "Tenés que estar DISPONIBLE para aceptar o rechazar ofertas.",
      "CONDUCTOR_NO_DISPONIBLE",
    );
  }

  const solicitud = MOCK_SOLICITUDES.find(
    (item) => item.oferta_id === oferta_id || item.id === oferta_id,
  );
  if (!solicitud) {
    throw new ErrorApi(404, "No encontramos la oferta.", "OFERTA_NO_ENCONTRADA");
  }
  if (
    solicitud.estado !== "PENDIENTE" ||
    estadoDemo.respuestas[solicitud.oferta_id]
  ) {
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
  await guardarEstadoDemo({
    estado: estado === "ACEPTADO" ? "OCUPADO" : estadoDemo.estado,
    respuestas: {
      ...estadoDemo.respuestas,
      [solicitud.oferta_id]: estado,
    },
    ofertaActiva:
      estado === "ACEPTADO" ? solicitud.oferta_id : estadoDemo.ofertaActiva,
    etapaViaje:
      estado === "ACEPTADO" ? "aceptado" : estadoDemo.etapaViaje,
  });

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

  const responderM5 = obtenerStub<ResponderM5Stub>("__responderOfertaM5");
  if (!responderM5) {
    throw new ErrorApi(
      501,
      "La respuesta en M5 sigue pendiente de autorización (T002).",
      "M5_NO_CONECTADO",
    );
  }

  await responderM5(oferta_id, cuerpo);

  const base = {
    oferta_id,
    solicitud_id: cuerpo.solicitud_id,
    id_conductor: cuerpo.id_conductor,
    respuesta: cuerpo.respuesta,
  };

  if (cuerpo.respuesta === "rechazado") {
    return { ...base, estado: "RECHAZADO" };
  }

  const actualizarM3 = obtenerStub<ActualizarM3Stub>("__actualizarEstadoM3");
  if (!actualizarM3) {
    throw new ErrorApi(
      501,
      "La actualización del estado en M3 sigue pendiente de la integración (T011).",
      "M3_NO_CONECTADO",
    );
  }

  try {
    await actualizarM3(sesion.idConductor, { estado: "OCUPADO" }, { token });
    return { ...base, estado: "OCUPADO" };
  } catch (err: unknown) {
    // M5 ya conservó la asignación: no se vuelve a responder, solo se reintenta M3.
    return {
      ...base,
      estado: "OCUPADO",
      error_estado: `No se pudo actualizar el estado en M3: ${mensajeDe(err)}`,
    };
  }
}

async function reintentarActualizacion(
  oferta_id: string,
): Promise<ResultadoResponderOferta> {
  "use server";

  if (usaMocks()) {
    return { oferta_id, estado: "OCUPADO", error_estado: null };
  }

  const token = (await cookies()).get(NOMBRE_COOKIE_SESION)?.value;
  const sesion = leerSesion(token);
  if (!token || !sesion) {
    redirect("/login");
  }

  const actualizarM3 = obtenerStub<ActualizarM3Stub>("__actualizarEstadoM3");
  if (!actualizarM3) {
    throw new ErrorApi(
      501,
      "La actualización del estado en M3 sigue pendiente de la integración (T011).",
      "M3_NO_CONECTADO",
    );
  }

  try {
    await actualizarM3(sesion.idConductor, { estado: "OCUPADO" }, { token });
    return {
      oferta_id,
      id_conductor: sesion.idConductor,
      estado: "OCUPADO",
      error_estado: null,
    };
  } catch (err: unknown) {
    return {
      oferta_id,
      id_conductor: sesion.idConductor,
      estado: "OCUPADO",
      error_estado: `No se pudo actualizar el estado en M3: ${mensajeDe(err)}`,
    };
  }
}

export default async function Page() {
  let solicitudes: Solicitud[] = [];
  let error: string | null = null;

  if (usaMocks()) {
    const estadoDemo = await leerEstadoDemo();
    // La UI vuelve a evaluar `vence_en` con su reloj y deshabilita la oferta
    // cuando expires; aquí solo se filtran las no pendientes.
    solicitudes = MOCK_SOLICITUDES.filter(
      (solicitud) =>
        solicitud.estado === "PENDIENTE" &&
        !estadoDemo.respuestas[solicitud.oferta_id],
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
    <PantallaConductor
      titulo="Pedidos entrantes"
      descripcion="Revisá tus solicitudes y aceptá o rechazá las que están pendientes."
    >
      <div className="solicitudes-toolbar">
        <p>
          Para pausar los pedidos,{" "}
          <Link
            href="/estado"
            className="solicitudes-cambiar-estado"
          >
            gestioná tu conexión
          </Link>
          .
        </p>
      </div>
      <ListadoSolicitudes
        solicitudes={solicitudes}
        error={error}
        responder={responder}
        reintentarActualizacion={reintentarActualizacion}
      />
    </PantallaConductor>
  );
}
