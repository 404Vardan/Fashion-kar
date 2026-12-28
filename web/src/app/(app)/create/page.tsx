import Link from "next/link";
import { Camera, Layers, MessageSquare, Sparkles } from "lucide-react";

const TOOLS = [
  {
    href: "/create/recreate",
    title: "Recreate from a screenshot",
    desc: "Upload a Pinterest or Instagram look. Find exact matches, alternatives, and missing pieces.",
    badge: "Hero Loop",
    icon: Camera,
  },
  {
    href: "/create/outfit",
    title: "Build an outfit",
    desc: "Combine pieces from your wardrobe with transparent rule-based compatibility feedback.",
    badge: "Deterministic",
    icon: Layers,
  },
  {
    href: "/create/tryon",
    title: "Try it on",
    desc: "Upload a photo and see yourself in up to three pieces from your closet. Your photo is never stored.",
    badge: "New",
    icon: Sparkles,
  },
  {
    href: "/create/stylist",
    title: "Ask the stylist",
    desc: "Get outfit suggestions grounded strictly in clothes you own, with clear explanations.",
    badge: "AI Stylist",
    icon: MessageSquare,
  },
] as const;

export default function CreatePage() {
  return (
    <div className="space-y-5">
      <header>
        <h1 className="text-xl font-bold tracking-tight text-zinc-950">Create</h1>
        <p className="text-xs text-zinc-500">
          Turn inspiration into wearable outfits from your own closet.
        </p>
      </header>

      <div className="space-y-3">
        {TOOLS.map(({ href, title, desc, badge, icon: Icon }) => (
          <Link
            key={href}
            href={href}
            className="flex items-start gap-3.5 rounded-2xl border border-zinc-200 bg-white p-4 transition-colors hover:border-zinc-400"
          >
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-zinc-950 text-white">
              <Icon className="h-5 w-5" />
            </div>
            <div className="flex-1">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-semibold text-zinc-950">{title}</h2>
                <span className="rounded-full bg-zinc-100 px-2 py-0.5 text-[10px] font-semibold text-zinc-700">
                  {badge}
                </span>
              </div>
              <p className="mt-1 text-xs leading-relaxed text-zinc-600">{desc}</p>
            </div>
          </Link>
        ))}
      </div>
    </div>
  );
}
