import type { MetadataRoute } from "next";
import { SITE_URL } from "@/lib/site";

export default function sitemap(): MetadataRoute.Sitemap {
  const pages: [string, number][] = [
    ["", 1],
    ["/silk", 0.8],
    ["/pricing", 0.8],
    ["/privacy", 0.3],
    ["/terms", 0.3],
    ["/refunds", 0.3],
    ["/contact", 0.4],
  ];
  return pages.map(([path, priority]) => ({
    url: `${SITE_URL}${path}`,
    lastModified: new Date(),
    changeFrequency: "monthly",
    priority,
  }));
}
