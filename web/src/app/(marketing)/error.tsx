"use client";

import { RouteError } from "@/components/RouteError";

export default function MarketingError(props: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <div className="min-h-screen bg-[#0b0a09] p-6">
      <RouteError {...props} dark />
    </div>
  );
}
