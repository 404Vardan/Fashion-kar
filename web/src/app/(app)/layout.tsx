import { BottomNav } from "@/components/BottomNav";
import { OfflineBanner } from "@/components/StateCard";
import { FxLayer } from "@/components/fx/FxLayer";
import { body, display } from "../fonts";

export default function AppShellLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <div className={`ft-app ${display.variable} ${body.variable}`}>
      <OfflineBanner />
      <FxLayer />
      <main className="fx-shell mx-auto min-h-screen max-w-md px-4 pb-24 pt-5">
        {children}
      </main>
      <BottomNav />
    </div>
  );
}
