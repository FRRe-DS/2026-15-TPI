import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "M3 Conductor",
    short_name: "M3 Conductor",
    description: "Plataforma de movilidad para conductores.",
    start_url: "/login",
    scope: "/",
    display: "standalone",
    background_color: "#edf1ec",
    theme_color: "#1d2b24",
    icons: [
      {
        src: "/icons/icon-192.png",
        sizes: "192x192",
        type: "image/png",
        purpose: "any",
      },
      {
        src: "/icons/icon-512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "maskable",
      },
    ],
  };
}
