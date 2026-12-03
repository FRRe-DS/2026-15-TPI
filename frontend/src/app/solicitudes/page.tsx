import React from "react";
import Link from "next/link";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { normalizarError, mensajeErrorIntegracion, type ErrorIntegracion } from "../../lib/errorIntegracion";
import { ErrorApi, actualizarEstado, listarSolicitudes } from "../../lib/api";
import {
  consultarRespuestaOfertaM5,
  listarOfertasPendientesM5,
  responderOferta,
  type CuerpoRespuestaOferta,
} from "../../lib/api.m5";
import { obtenerCredencialM5 } from "../../lib/credencialM5";
import { verificarOfertaAceptadaM5 } from "../../lib/aceptacionM5";
import { mismoUuid } from "../../lib/ids";
import { NOMBRE_COOKIE_SESION } from "../../lib/sesion";
import { verificarSesion } from "../../lib/sesion-verificada";
import { MOCK_OFERTA_FALLO_M3, MOCK_SOLICITUDES } from "../../mocks/conductor.mock";
import { ListadoSolicitudes } from "../../components/ListadoSolicitudes";
import { RefrescoAutomatico } from "../../components/RefrescoAutomatico";
import type {
  RespuestaOfertaRequest,
  RespuestaOferta,
  ResultadoConsultaOferta,
  RespuestaAccionOferta,
  ResultadoResponderOferta,
  Solicitud,
} from "../../lib/tipos";

export const dynamic = "force-dynamic";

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

function usaMocks(): boolean {
  return process.env.USE_MOCK === "true";
}

/**
 * Gate explícito de #163.11: la escritura real en M5 queda apagada hasta que
 * T002 cierre la verificación autorizada de la asignación. Se habilita solo con
 * `M5_RESPUESTA_HABILITADA=true`.
 */
function respuestaM5Habilitada(): boolean {
  return (process.env.M5_RESPUESTA_HABILITADA ?? "").trim().toLowerCase() === "true";
}

/**
 * Decide qué decisión quedó incierta tras un fallo de M5. Un 409 con motivo
 * `ya_asignada` o `solicitud_cancelada` es definitivo; `ya_aceptada` significa
 * que el conductor ya tiene la aceptación, sea cual sea la decisión intentada.
 */
function decisionIncierta(fallo: ErrorIntegracion, intentada: RespuestaOferta): RespuestaOferta | null {
  if (fallo.status === 409) {
    if (fallo.motivo === "ya_aceptada") return "aceptado";
    if (fallo.motivo === "ya_asignada" || fallo.motivo === "solicitud_cancelada") return null;
    return intentada;
  }
  return fallo.incierto ? intentada : null;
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
    ...(estado === "ACEPTADO" && solicitud.oferta_id === MOCK_OFERTA_FALLO_M3
      ? { error_estado: ESTADO_PENDIENTE_M3 }
      : {}),
  };
}

const ESTADO_PENDIENTE_M3 =
  "La asignación se confirmó, pero el estado todavía no se actualizó.";

const ESTADO_SIN_VERIFICAR_M5 =
  "No pudimos verificar la aceptación. Reintentá la actualización.";

/**
 * Pasa al conductor a OCUPADO en M3 tras una aceptación ya confirmada. Si M3
 * falla o no confirma, la oferta queda ACEPTADA con el fallo normalizado para
 * poder reintentar sin volver a escribir en M5.
 */
async function sincronizarOcupado(
  token: string,
  idConductor: string,
  base: Pick<Solicitud, "oferta_id" | "solicitud_id" | "id_conductor" | "respuesta">,
): Promise<ResultadoResponderOferta> {
  try {
    const estado = await actualizarEstado(idConductor, { estado: "OCUPADO" }, { token });
    if (estado?.estado !== "OCUPADO") {
      throw new ErrorApi(502, "No se pudo confirmar el estado del conductor.", "RESPUESTA_INCONSISTENTE");
    }
    return { ...base, estado: "OCUPADO" };
  } catch (err: unknown) {
    return aceptadaConFallo(base, normalizarError(err, "M3"));
  }
}

function aceptadaConFallo(
  base: Pick<Solicitud, "oferta_id" | "solicitud_id" | "id_conductor" | "respuesta">,
  falloEstado: ErrorIntegracion,
): ResultadoResponderOferta {
  return {
    ...base,
    estado: "ACEPTADO",
    falloEstado,
    error_estado: `${falloEstado.modulo === "M5" ? ESTADO_SIN_VERIFICAR_M5 : ESTADO_PENDIENTE_M3} ${falloEstado.mensaje}`,
  };
}

async function responder(
  oferta_id: string,
  cuerpo: RespuestaOfertaRequest,
): Promise<RespuestaAccionOferta> {
  "use server";

  if (usaMocks()) {
    return responderMock(oferta_id, cuerpo);
  }

  const token = (await cookies()).get(NOMBRE_COOKIE_SESION)?.value;
  const sesion = await verificarSesion(token);
  if (!token || !sesion) {
    redirect("/login");
  }

  // #163.11: sin el flag explícito no se escribe en M5 real, aunque exista
  // credencial de servicio configurada.
  if (!respuestaM5Habilitada()) {
    return {
      fallo: normalizarError(
        new ErrorApi(
          503,
          "La respuesta real a M5 está deshabilitada hasta cerrar T002.",
          "M5_NO_CONECTADO",
        ),
        "M5",
      ),
      decisionIncierta: null,
    };
  }

  // #163.2: antes de pedir la credencial de servicio, la oferta tiene que
  // estar pendiente para el conductor autenticado. M3 valida la firma del token.
  let pendientes: Solicitud[];
  try {
    pendientes = await listarSolicitudes(sesion.idConductor, {
      token,
      estado: "PENDIENTE",
    });
  } catch (error) {
    return { fallo: normalizarError(error, "M3"), decisionIncierta: null };
  }

  const esPropia = pendientes.some(
    (oferta) =>
      mismoUuid(oferta.oferta_id, oferta_id) &&
      mismoUuid(oferta.solicitud_id, cuerpo.solicitud_id),
  );
  if (!esPropia) {
    return {
      fallo: normalizarError(
        new ErrorApi(
          403,
          "La oferta no está pendiente para este conductor.",
          "OFERTA_NO_PERTENECE",
        ),
        "frontend",
      ),
      decisionIncierta: null,
    };
  }

  let enviada = false;
  let repetida: boolean;
  try {
    const credencialM5 = await obtenerCredencialM5();
    enviada = true;
    ({ repetida } = await responderOferta(
      aCuerpoM5(oferta_id, cuerpo, sesion.idConductor),
      credencialM5,
    ));
  } catch (error) {
    const fallo = normalizarError(error, "M5");
    return {
      fallo,
      decisionIncierta: enviada ? decisionIncierta(fallo, cuerpo.respuesta) : null,
    };
  }

  const base = {
    oferta_id,
    solicitud_id: cuerpo.solicitud_id,
    id_conductor: sesion.idConductor,
    respuesta: cuerpo.respuesta,
  };

  if (cuerpo.respuesta === "rechazado") {
    return { ...base, estado: "RECHAZADO" };
  }

  return sincronizarOcupado(token, sesion.idConductor, base);
}

async function consultarRespuesta(
  ofertaId: string,
  solicitudId: string,
  decision: RespuestaOferta,
): Promise<ResultadoConsultaOferta> {
  "use server";

  const token = (await cookies()).get(NOMBRE_COOKIE_SESION)?.value;
  const sesion = await verificarSesion(token);
  if (!sesion) {
    return { fallo: normalizarError(new ErrorApi(401, "Sesión vencida.", "SESION_REQUERIDA"), "frontend") };
  }

  try {
    if (decision !== "aceptado" && decision !== "rechazado") {
      throw new ErrorApi(400, "Decisión inválida.");
    }
    const credencial = await obtenerCredencialM5();
    const estadoBuscado = decision === "aceptado" ? "aceptada" : "rechazada";
    const oferta = await consultarRespuestaOfertaM5(ofertaId, sesion.idConductor, credencial, estadoBuscado);
    if (!oferta || !mismoUuid(oferta.oferta_id, ofertaId) ||
      !mismoUuid(oferta.conductor_id, sesion.idConductor) ||
      !mismoUuid(oferta.solicitud_id, solicitudId) || oferta.estado !== estadoBuscado) {
      return { fallo: {
        modulo: "M5", status: null, codigo: null, reintentarEnSegundos: null, incierto: true,
        mensaje: "La oferta todavía no está confirmada. No se puede reenviar ni cambiar la decisión con seguridad.",
      } };
    }
    return { estado: decision === "aceptado" ? "ACEPTADO" : "RECHAZADO" };
  } catch (error) {
    return { fallo: normalizarError(error, "M5") };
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
  const sesion = await verificarSesion(token);
  if (!token || !sesion) {
    redirect("/login");
  }

  const base = { oferta_id, solicitud_id, id_conductor: sesion.idConductor, respuesta: "aceptado" as const };

  // La aceptación ya está en M5: solo se la lee para comprobar que sigue siendo
  // de este conductor y de esta solicitud. Nunca se vuelve a enviar.
  try {
    const aceptada = await verificarOfertaAceptadaM5(oferta_id, sesion.idConductor);
    if (!aceptada || !mismoUuid(aceptada.oferta_id, oferta_id) ||
      !mismoUuid(aceptada.id_conductor, sesion.idConductor) ||
      !mismoUuid(aceptada.solicitud_id, solicitud_id)) {
      throw new ErrorApi(
        409,
        "No pudimos confirmar que esta oferta esté aceptada.",
        "ACEPTACION_NO_VERIFICADA",
      );
    }
  } catch (err: unknown) {
    return aceptadaConFallo(base, normalizarError(err, "M5"));
  }

  return sincronizarOcupado(token, sesion.idConductor, base);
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
    const sesion = await verificarSesion(token);

    if (!token || !sesion) {
      redirect("/login");
    }

    try {
      const deM3 = await listarSolicitudes(sesion.idConductor, { token });

      // M3 conserva la oferta aunque M5 ya la haya respondido. Solo se
      // muestran las que M5 todavía considera pendientes; si M5 no responde,
      // se conserva el listado de M3 como respaldo.
      try {
        const credencial = await obtenerCredencialM5();
        const pendientes = await listarOfertasPendientesM5(
          sesion.idConductor,
          credencial,
        );
        const idsPendientes = new Set(
          pendientes.map((oferta) => oferta.oferta_id),
        );
        solicitudes = deM3.filter((solicitud) =>
          idsPendientes.has(solicitud.oferta_id),
        );
      } catch {
        solicitudes = deM3;
      }
    } catch (err: unknown) {
      error = mensajeErrorIntegracion(normalizarError(err, "M3"));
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
        modoReal={!usaMocks()}
        solicitudes={solicitudes}
        error={error}
        responder={responder}
        consultarRespuesta={usaMocks() ? undefined : consultarRespuesta}
        reintentarActualizacion={reintentarActualizacion}
      />
      {!usaMocks() && <RefrescoAutomatico segundos={4} />}
    </main>
  );
}
