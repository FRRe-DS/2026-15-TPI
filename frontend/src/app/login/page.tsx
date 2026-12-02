import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { FormularioLogin } from "../../components/FormularioLogin";
import { NOMBRE_COOKIE_SESION } from "../../lib/sesion";
import { verificarSesion } from "../../lib/sesion-verificada";

export const dynamic = "force-dynamic";

export default async function Page() {
  const token = (await cookies()).get(NOMBRE_COOKIE_SESION)?.value;

  // Solo una sesión con firma válida evita volver a autenticarse.
  if (await verificarSesion(token)) redirect("/estado");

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
