import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "M.O.N.E.Y. Milestones",
    short_name: "MONEY",
    description: "A clear, calm path to financial freedom.",
    start_url: "/",
    display: "standalone",
    background_color: "#f6f7f1",
    theme_color: "#f6f7f1",
    orientation: "portrait",
    icons: [
      {
        src: "/icon.svg",
        sizes: "any",
        type: "image/svg+xml",
        purpose: "any",
      },
    ],
  };
}
