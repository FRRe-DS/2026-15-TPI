import React from "react";
import "@fontsource-variable/dm-sans";
import "./globals.css";
import { Navegacion } from "../components/Navegacion";

export const metadata = {
  title: "Módulo M3 - Conductores y Vehículos",
  description: "Plataforma de Movilidad - Módulo de Conductores",
};

export const viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#f3f6ea",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="es">
      <body style={{ margin: 0, padding: 0 }}>
        <Navegacion />
        {children}
      </body>
    </html>
  );
}
