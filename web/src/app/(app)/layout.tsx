import { BottomNav } from "@/components/BottomNav";
import { OfflineBanner } from "@/components/StateCard";

export default function AppShellLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <>
      <OfflineBanner />
      <main className="mx-auto min-h-screen max-w-md px-4 pb-24 pt-5">
        {children}
      </main>
      <BottomNav />
    </>
  );
}
