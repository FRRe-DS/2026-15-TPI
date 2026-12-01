import { NextResponse } from "next/server";
import {
  NOMBRE_COOKIE_SESION,
  iniciarSesion,
  opcionesCookieSesion,
} from "../../../lib/sesion";
import { ErrorAutenticacion } from "../../../lib/token";
import { NOMBRE_COOKIE_ESTADO_DEMO } from "../../../lib/estado-demo";
import { uid } from "../../../mocks/ids.mock";

const esProduccion = () => process.env.NODE_ENV === "production";

export async function POST(request: Request) {
  let cuerpo: unknown;
  try {
    cuerpo = await request.json();
  } catch {
    cuerpo = null;
  }

  const { usuario, password } = (cuerpo ?? {}) as { usuario?: unknown; password?: unknown };
  if (typeof usuario !== "string" || typeof password !== "string" || !usuario || !password) {
    return NextResponse.json(
      { codigo: "SOLICITUD_INVALIDA", mensaje: "Usuario y contraseña son obligatorios." },
      { status: 400 }
    );
  }

  if (process.env.USE_MOCK === "true") {
    const parte = (valor: unknown) =>
      Buffer.from(JSON.stringify(valor)).toString("base64url");
    const accessToken = `${parte({ alg: "none", typ: "JWT" })}.${parte({
      id_conductor: uid(1),
      exp: Math.floor(Date.now() / 1000) + 60 * 60,
    })}.demo`;
    const respuesta = NextResponse.json({ idConductor: uid(1) });
    respuesta.cookies.set(
      NOMBRE_COOKIE_SESION,
      accessToken,
      opcionesCookieSesion(
        60 * 60,
        esProduccion() && new URL(request.url).protocol === "https:",
      ),
    );
    respuesta.cookies.set(NOMBRE_COOKIE_ESTADO_DEMO, "", {
      httpOnly: true,
      sameSite: "lax",
      path: "/",
      maxAge: 0,
    });
    return respuesta;
  }

  try {
    const sesion = await iniciarSesion(usuario, password);
    const respuesta = NextResponse.json({ idConductor: sesion.idConductor });
    respuesta.cookies.set(
      NOMBRE_COOKIE_SESION,
      sesion.accessToken,
      opcionesCookieSesion(sesion.expiresIn, esProduccion())
    );
    return respuesta;
  } catch (error: unknown) {
    if (error instanceof ErrorAutenticacion) {
      return NextResponse.json(
        { codigo: "CREDENCIALES_INVALIDAS", mensaje: "No se pudo iniciar sesión. Revisá tus datos e intentá de nuevo." },
        { status: 401 }
      );
    }
    return NextResponse.json(
      { codigo: "ERROR_INTERNO", mensaje: "No se pudo iniciar sesión." },
      { status: 500 }
    );
  }
}

export async function DELETE() {
  const respuesta = NextResponse.json({ cerrada: true });
  respuesta.cookies.set(NOMBRE_COOKIE_SESION, "", opcionesCookieSesion(0, esProduccion()));
  respuesta.cookies.set(NOMBRE_COOKIE_ESTADO_DEMO, "", {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    maxAge: 0,
  });
  return respuesta;
}