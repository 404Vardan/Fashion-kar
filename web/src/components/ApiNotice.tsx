import { PlugZap } from "lucide-react";
import { API_CONFIGURED, API_NOT_CONNECTED_MESSAGE } from "@/lib/api/client";

/** Shown on AI screens when this build has no backend URL. Renders nothing otherwise. */
export function ApiNotice({ feature }: { feature: string }) {
  if (API_CONFIGURED) return null;
  return (
    <div
      role="status"
      className="flex items-start gap-3 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-amber-950"
    >
      <PlugZap className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
      <div className="space-y-1">
        <p className="text-sm font-semibold">{feature} is coming soon</p>
        <p className="text-xs leading-relaxed">{API_NOT_CONNECTED_MESSAGE}</p>
      </div>
    </div>
  );
}
