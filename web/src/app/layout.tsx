import type { Metadata, Viewport } from "next";
import "./globals.css";
import { AnalyticsStart } from "@/components/AnalyticsStart";

export const metadata: Metadata = {
  metadataBase: new URL(process.env.NEXT_PUBLIC_SITE_URL || "http://localhost:3000"),
  title: "Fashion Twin — Cloth Is Data",
  description:
    "Discover it. Style it. Try it. Wear it. Share it. Upload an outfit screenshot and match what you already own.",
  openGraph: {
    title: "Fashion Twin — Cloth Is Data",
    description:
      "Upload an outfit screenshot. In ~30 seconds, see which pieces you already own, closest substitutes, and what is missing.",
  },
  twitter: { card: "summary_large_image" },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#052B30",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body className="min-h-screen antialiased">
        {children}
        <AnalyticsStart />
      </body>
    </html>
  );
}
