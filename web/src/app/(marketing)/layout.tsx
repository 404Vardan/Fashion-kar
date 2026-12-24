import { body, display } from "../fonts";

export default function MarketingLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <div className={`ft-landing ${display.variable} ${body.variable}`}>{children}</div>
  );
}
