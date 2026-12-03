import { redirect } from "next/navigation";

export const dynamic = "force-dynamic";

/**
 * La entrada de la app del conductor es el login. El listado público de
 * conductores se conserva en `/conductores`.
 */
export default function Page() {
  redirect("/login");
}
