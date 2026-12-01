import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { FormularioLogin } from "../../components/FormularioLogin";
import { NOMBRE_COOKIE_SESION, leerSesion } from "../../lib/sesion";
import styles from "./login.module.css";

export const dynamic = "force-dynamic";

export default async function Page() {
  const token = (await cookies()).get(NOMBRE_COOKIE_SESION)?.value;

  // Si ya hay una sesión vigente, el conductor no necesita volver a autenticarse.
  if (leerSesion(token)) redirect("/estado");

  return (
    <main className={styles.escena}>
      <div className={styles.fondoMapa} aria-hidden="true" />
      <div className={styles.contenido}>
        <div className={styles.marca} aria-hidden="true">
          M3
        </div>
        <p className={styles.etiqueta}>Plataforma de movilidad</p>
        <FormularioLogin modoDemo={process.env.USE_MOCK === "true"} />
      </div>
    </main>
  );
}
