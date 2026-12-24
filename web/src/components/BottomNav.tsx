"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Compass, Home, PlusCircle, Shirt, User } from "lucide-react";

const TABS = [
  { href: "/home", label: "Home", icon: Home },
  { href: "/discover", label: "Discover", icon: Compass },
  { href: "/create", label: "Create", icon: PlusCircle },
  { href: "/wardrobe", label: "Wardrobe", icon: Shirt },
  { href: "/profile", label: "Profile", icon: User },
] as const;

export function BottomNav() {
  const pathname = usePathname();

  return (
    <nav
      aria-label="Primary navigation"
      className="fixed bottom-0 inset-x-0 z-40 border-t border-zinc-200 bg-white/95 backdrop-blur-md"
    >
      <div className="mx-auto flex max-w-md items-center justify-around px-1 py-1">
        {TABS.map(({ href, label, icon: Icon }) => {
          const active =
            href === "/home" ? pathname === "/home" : pathname.startsWith(href);
          return (
            <Link
              key={href}
              href={href}
              className={`flex min-h-[44px] min-w-[56px] flex-col items-center justify-center rounded-xl px-2 py-1 text-[11px] font-medium transition-colors ${
                active
                  ? "fx-tab-active text-zinc-950 font-semibold"
                  : "text-zinc-500 hover:text-zinc-800"
              }`}
              aria-current={active ? "page" : undefined}
            >
              <Icon className="h-5 w-5 mb-0.5" strokeWidth={active ? 2.2 : 1.75} />
              <span>{label}</span>
              {active ? (
                <span aria-hidden="true" className="fx-tab-stitch mt-0.5" />
              ) : (
                <span aria-hidden="true" className="mt-0.5 h-[2px]" />
              )}
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
