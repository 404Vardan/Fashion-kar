import { Hanken_Grotesk, Rozha_One } from "next/font/google";

// Rozha One: a high-contrast display face drawn for Devanagari and Latin together.
const display = Rozha_One({
  weight: "400",
  subsets: ["latin", "devanagari"],
  display: "swap",
  variable: "--font-display",
});

const body = Hanken_Grotesk({
  subsets: ["latin"],
  weight: ["400", "500", "600"],
  display: "swap",
  variable: "--font-body",
});

export default function MarketingLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <div className={`ft-landing ${display.variable} ${body.variable}`}>{children}</div>
  );
}
