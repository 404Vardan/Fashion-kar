import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Fashion Twin — AI Wardrobe & Stylist",
    short_name: "Fashion Twin",
    description:
      "Discover it. Recognise it. Match to your wardrobe. Build outfits with your Fashion Twin.",
    start_url: "/",
    display: "standalone",
    background_color: "#faf8f5",
    theme_color: "#18181b",
    orientation: "portrait",
  };
}
