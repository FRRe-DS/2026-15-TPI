"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

/** Vuelve a pedir la pantalla al servidor cada pocos segundos, sin recargarla. */
export function RefrescoAutomatico({ segundos }: { segundos: number }) {
  const router = useRouter();

  useEffect(() => {
    const reloj = window.setInterval(() => router.refresh(), segundos * 1000);
    return () => window.clearInterval(reloj);
  }, [router, segundos]);

  return null;
}
