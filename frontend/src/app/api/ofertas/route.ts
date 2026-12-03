import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { listarSolicitudes } from "../../../lib/api";
import { listarOfertasPendientesM5 } from "../../../lib/api.m5";
import { obtenerCredencialM5 } from "../../../lib/credencialM5";
import { NOMBRE_COOKIE_SESION } from "../../../lib/sesion";
import { verificarSesion } from "../../../lib/sesion-verificada";
import type { Solicitud } from "../../../lib/tipos";

export const dynamic = "force-dynamic";

/**
 * Ofertas pendientes y vigentes del conductor, para avisarle desde cualquier
 * pantalla. Solo lectura: responder se sigue haciendo en Pedidos.
 */
export async function GET() {
  if (process.env.USE_MOCK === "true") return NextResponse.json({ ofertas: [] });

  const token = (await cookies()).get(NOMBRE_COOKIE_SESION)?.value;
  const sesion = await verificarSesion(token);
  if (!token || !sesion) return NextResponse.json({ ofertas: [] }, { status: 401 });

  let deM3: Solicitud[];
  try {
    deM3 = await listarSolicitudes(sesion.idConductor, { token, estado: "PENDIENTE" });
  } catch {
    return NextResponse.json({ ofertas: [] }, { status: 502 });
  }

  let vigentes = deM3.filter((oferta) => Date.parse(oferta.vence_en) > Date.now());

  // Igual que en Pedidos: M3 puede conservar ofertas que M5 ya resolvió.
  if (vigentes.length > 0) {
    try {
      const pendientes = await listarOfertasPendientesM5(
        sesion.idConductor,
        await obtenerCredencialM5(),
      );
      const ids = new Set(pendientes.map((oferta) => oferta.oferta_id));
      vigentes = vigentes.filter((oferta) => ids.has(oferta.oferta_id));
    } catch {
      // Sin respuesta de M5 se avisa con lo que informa M3.
    }
  }

  return NextResponse.json({
    ofertas: vigentes.map(({ oferta_id, vence_en }) => ({ oferta_id, vence_en })),
  });
}
