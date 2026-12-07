import type { MetadataRoute } from "next";

// Install as an app (Add to Home Screen): opens on its own, without the browser bars.
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "CampusTwin",
    short_name: "CampusTwin",
    start_url: "/dashboard",
    display: "standalone",
    background_color: "#ffffff",
    theme_color: "#ffffff",
    icons: [
      { src: "/icons/app-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icons/app-512.png", sizes: "512x512", type: "image/png" },
    ],
  };
}
