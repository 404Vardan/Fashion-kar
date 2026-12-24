import { Hanken_Grotesk, Rozha_One } from "next/font/google";

// Rozha One: a high-contrast display face drawn for Devanagari and Latin together.
export const display = Rozha_One({
  weight: "400",
  subsets: ["latin", "devanagari"],
  display: "swap",
  variable: "--font-display",
});

export const body = Hanken_Grotesk({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  display: "swap",
  variable: "--font-body",
});
