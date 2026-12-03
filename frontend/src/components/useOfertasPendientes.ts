"use client";

import { useEffect, useState } from "react";

export const INTERVALO_OFERTAS_MS = 4000;

export interface OfertaAvisada {
  oferta_id: string;
  vence_en: string;
}

/** Consulta periódicamente si hay pedidos esperando respuesta. */
export function useOfertasPendientes(activa = true): OfertaAvisada[] {
  const [ofertas, setOfertas] = useState<OfertaAvisada[]>([]);

  useEffect(() => {
    if (!activa) return;
    let activo = true;
    async function consultar() {
      try {
        const respuesta = await fetch("/api/ofertas", { cache: "no-store" });
        const datos = respuesta.ok ? await respuesta.json() : null;
        if (activo) setOfertas(Array.isArray(datos?.ofertas) ? datos.ofertas : []);
      } catch {
        // Sin conexión no se avisa; se reintenta en el próximo ciclo.
      }
    }
    void consultar();
    const intervalo = setInterval(consultar, INTERVALO_OFERTAS_MS);
    return () => {
      activo = false;
      clearInterval(intervalo);
    };
  }, [activa]);

  return activa ? ofertas : [];
}
