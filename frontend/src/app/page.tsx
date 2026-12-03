import { redirect } from "next/navigation";

export const dynamic = "force-dynamic";

/**
 * La entrada de la app del conductor es el login. El listado público de
 * conductores se eliminó para no exponer datos personales sin autenticación.
 */
export default function Page() {
  redirect("/login");
}
