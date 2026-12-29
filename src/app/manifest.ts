import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Money tracker", short_name: "Money", description: "See where your money went, what changed, and whether you’re on track.",
    start_url: "/", display: "standalone", background_color: "#d9cdb9", theme_color: "#d9cdb9",
    icons: [{ src: "/icon.svg", sizes: "any", type: "image/svg+xml" }, { src: "/icon-192.png", sizes: "192x192", type: "image/png" }, { src: "/icon-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" }],
  };
}
