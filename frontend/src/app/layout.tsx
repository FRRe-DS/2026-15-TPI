import React from "react";
import type { Viewport } from "next";
import "./globals.css";
import { Navegacion } from "../components/Navegacion";

export const metadata = {
  title: "Módulo M3 - Conductores y Vehículos",
  description: "Plataforma de Movilidad - Módulo de Conductores",
  applicationName: "M3 Conductor",
  appleWebApp: {
    capable: true,
    statusBarStyle: "black-translucent" as const,
    title: "M3 Conductor",
  },
  icons: {
    apple: "/apple-touch-icon.png",
  },
};

export const viewport: Viewport = {
  themeColor: "#1d2b24",
  viewportFit: "cover",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="es">
      <body>
        <Navegacion />
        {children}
      </body>
    </html>
  );
}
