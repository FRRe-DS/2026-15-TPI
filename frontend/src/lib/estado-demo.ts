import { cookies } from "next/headers";
import { esUuid } from "./ids";
import type { EstadoOperativo } from "./tipos";

export const NOMBRE_COOKIE_ESTADO_DEMO = "m3_demo_estado";

type RespuestaDemo = "ACEPTADO" | "RECHAZADO";
export type EtapaViajeDemo =
  | "aceptado"
  | "llegada"
  | "en_curso"
  | "completado"
  | "cancelado";

export interface EstadoDemoConductor {
  estado: EstadoOperativo;
  respuestas: Record<string, RespuestaDemo>;
  ofertaActiva: string | null;
  etapaViaje: EtapaViajeDemo | null;
  persistido: boolean;
}

const estadosValidos: EstadoOperativo[] = [
  "DESCONECTADO",
  "CONECTADO",
  "DISPONIBLE",
  "OCUPADO",
];
const etapasViajeValidas: EtapaViajeDemo[] = [
  "aceptado",
  "llegada",
  "en_curso",
  "completado",
  "cancelado",
];

function estadoInicial(): EstadoDemoConductor {
  return {
    estado: "CONECTADO",
    respuestas: {},
    ofertaActiva: null,
    etapaViaje: null,
    persistido: false,
  };
}

function decodificarEstado(valor: string | undefined): EstadoDemoConductor {
  if (!valor) return estadoInicial();

  try {
    const datos: unknown = JSON.parse(
      Buffer.from(valor, "base64url").toString("utf8"),
    );
    if (datos === null || typeof datos !== "object") return estadoInicial();

    const candidato = datos as Record<string, unknown>;
    if (!estadosValidos.includes(candidato.estado as EstadoOperativo)) {
      return estadoInicial();
    }

    const respuestas: Record<string, RespuestaDemo> = {};
    if (
      candidato.respuestas !== null &&
      typeof candidato.respuestas === "object" &&
      !Array.isArray(candidato.respuestas)
    ) {
      for (const [oferta, respuesta] of Object.entries(candidato.respuestas)) {
        if (
          esUuid(oferta) &&
          (respuesta === "ACEPTADO" || respuesta === "RECHAZADO")
        ) {
          respuestas[oferta] = respuesta;
        }
      }
    }

    return {
      estado: candidato.estado as EstadoOperativo,
      respuestas,
      ofertaActiva: esUuid(candidato.ofertaActiva)
        ? candidato.ofertaActiva
        : null,
      etapaViaje: etapasViajeValidas.includes(
        candidato.etapaViaje as EtapaViajeDemo,
      )
        ? (candidato.etapaViaje as EtapaViajeDemo)
        : null,
      persistido: true,
    };
  } catch {
    return estadoInicial();
  }
}

export async function leerEstadoDemo(): Promise<EstadoDemoConductor> {
  const cookieStore = await cookies();
  return decodificarEstado(
    cookieStore.get(NOMBRE_COOKIE_ESTADO_DEMO)?.value,
  );
}

export async function guardarEstadoDemo(
  estado: Omit<EstadoDemoConductor, "persistido">,
): Promise<void> {
  const cookieStore = await cookies();
  const valor = Buffer.from(
    JSON.stringify({
      estado: estado.estado,
      respuestas: estado.respuestas,
      ofertaActiva: estado.ofertaActiva,
      etapaViaje: estado.etapaViaje,
    }),
  ).toString("base64url");

  cookieStore.set(NOMBRE_COOKIE_ESTADO_DEMO, valor, {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    maxAge: 60 * 60 * 24,
    secure: false,
  });
}
