import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { FormularioLogin } from "../../components/FormularioLogin";
import { obtenerEstado } from "../../lib/api";
import { NOMBRE_COOKIE_SESION } from "../../lib/sesion";
import { verificarSesion } from "../../lib/sesion-verificada";

export const dynamic = "force-dynamic";

export default async function Page() {
  const token = (await cookies()).get(NOMBRE_COOKIE_SESION)?.value;

  // Solo una sesión con firma válida evita volver a autenticarse. Si el
  // conductor está ocupado, entra directo al viaje.
  const sesion = await verificarSesion(token);
  if (sesion) {
    let destino = "/estado";
    try {
      const actual = await obtenerEstado(sesion.idConductor, {
        token: sesion.token,
      });
      if (actual.estado === "OCUPADO") destino = "/viaje";
    } catch {
      // Sin respuesta de M3 se mantiene el estado como destino seguro.
    }
    redirect(destino);
  }

  return (
    <main
      style={{
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        minHeight: "100vh",
        padding: "2rem",
        boxSizing: "border-box",
        backgroundColor: "var(--color-bg-canvas, #f8fafc)",
      }}
    >
      <FormularioLogin />
    </main>
  );
}
