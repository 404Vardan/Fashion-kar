import type { MetadataRoute } from "next";
import { SITE_URL } from "@/lib/site";

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      {
        userAgent: "*",
        allow: ["/", "/silk", "/pricing", "/privacy", "/terms"],
        // Signed-in app screens hold personal closets; nothing there for search engines
        disallow: ["/home", "/wardrobe", "/create", "/discover", "/profile", "/auth", "/admin", "/unsubscribe", "/api/"],
      },
    ],
    sitemap: `${SITE_URL}/sitemap.xml`,
  };
}
