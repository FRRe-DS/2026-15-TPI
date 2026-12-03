import { NextResponse } from "next/server";
import { obtenerEstado } from "../../../lib/api";
import {
  NOMBRE_COOKIE_SESION,
  iniciarSesion,
  opcionesCookieSesion,
} from "../../../lib/sesion";
import { ErrorAutenticacion } from "../../../lib/keycloak";

/**
 * La cookie solo puede marcarse `Secure` si la petición llegó por HTTPS.
 * En local la app se sirve por HTTP: si se marca `Secure`, el navegador
 * descarta la cookie y el login vuelve siempre a `/login`.
 */
function esConexionSegura(request: Request): boolean {
  const reenviado = request.headers
    .get("x-forwarded-proto")
    ?.split(",")[0]
    ?.trim()
    .toLowerCase();
  if (reenviado) return reenviado === "https";
  try {
    return new URL(request.url).protocol === "https:";
  } catch {
    return false;
  }
}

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

  try {
    const sesion = await iniciarSesion(usuario, password);

    // El estado decide a qué pantalla entrar. Si M3 no responde, el login
    // sigue siendo válido y la app abre el estado por defecto.
    let estado: string | null = null;
    try {
      const actual = await obtenerEstado(sesion.idConductor, {
        token: sesion.accessToken,
      });
      estado = actual.estado;
    } catch {
      estado = null;
    }

    const respuesta = NextResponse.json({
      idConductor: sesion.idConductor,
      estado,
    });
    respuesta.cookies.set(
      NOMBRE_COOKIE_SESION,
      sesion.accessToken,
      opcionesCookieSesion(sesion.expiresIn, esConexionSegura(request))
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

export async function DELETE(request: Request) {
  const respuesta = NextResponse.json({ cerrada: true });
  respuesta.cookies.set(
    NOMBRE_COOKIE_SESION,
    "",
    opcionesCookieSesion(0, esConexionSegura(request))
  );
  return respuesta;
}