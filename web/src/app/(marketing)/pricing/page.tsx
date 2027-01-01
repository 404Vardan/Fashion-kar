import type { Metadata } from "next";
import Link from "next/link";
import { Check } from "lucide-react";
import { LegalPage } from "@/components/landing/LegalPage";
import { UpgradeButton } from "@/components/billing/ProPlan";
// The same file the API enforces, so the page can never promise more than the server allows
import quotas from "../../../../../api/config/quotas.json";

export const metadata: Metadata = {
  title: "Pricing · Fashion Twin",
  description: "Start free. Pro gives you higher daily limits for ₹199 a month.",
};

const L = quotas.daily_limits;
const P = { ...L, ...quotas.pro_daily_limits };
const PRICE = quotas.pro_price_inr_monthly;

const FREE = [
  `Add up to ${L.garment_analyze} garments a day to your closet`,
  `${L.inspiration_recreate} screenshot recreates a day`,
  `${L.stylist_suggest} stylist questions a day`,
  `${L.tryon} virtual try-ons a day`,
  "Outfit scoring and lookbook, unlimited",
  "Private by default; delete anything, any time",
];

const PRO = [
  `Add up to ${P.garment_analyze} garments a day`,
  `${P.inspiration_recreate} screenshot recreates a day`,
  `${P.stylist_suggest} stylist questions a day`,
  `${P.tryon} virtual try-ons a day`,
  "Everything in Free",
  "Cancel any time from your profile",
];

export default function PricingPage() {
  return (
    <LegalPage title="Start free. Go Pro when you're hooked." prose={false}>
      <div className="grid gap-4 md:grid-cols-2">
        <section className="rounded-3xl border border-(--silk)/20 p-6">
          <p className="text-sm uppercase tracking-[0.16em] text-(--thread)">Free</p>
          <p className="ft-display mt-2 text-5xl">₹0</p>
          <p className="mt-1 text-sm text-(--thread)">Forever, during the beta</p>
          <ul className="mt-6 space-y-3">
            {FREE.map((f) => (
              <li key={f} className="flex gap-2.5 text-[15px]">
                <Check className="mt-0.5 h-4 w-4 shrink-0 text-(--zari-hi)" /> {f}
              </li>
            ))}
          </ul>
          <Link
            href="/home"
            className="mt-8 inline-flex min-h-[48px] w-full items-center justify-center rounded-full bg-(--zari) font-semibold text-(--sindoor-night) hover:bg-(--zari-hi)"
          >
            Open your wardrobe
          </Link>
        </section>

        <section className="relative rounded-3xl border border-(--zari)/60 bg-(--zari)/[.06] p-6">
          <span className="absolute right-5 top-5 rounded-full bg-(--zari) px-3 py-1 text-xs font-semibold text-(--sindoor-night)">
            For regulars
          </span>
          <p className="text-sm uppercase tracking-[0.16em] text-(--thread)">Pro</p>
          <p className="ft-display mt-2 text-5xl">₹{PRICE}</p>
          <p className="mt-1 text-sm text-(--thread)">billed monthly; cancel any time</p>
          <ul className="mt-6 space-y-3">
            {PRO.map((f) => (
              <li key={f} className="flex gap-2.5 text-[15px]">
                <Check className="mt-0.5 h-4 w-4 shrink-0 text-(--zari-hi)" /> {f}
              </li>
            ))}
          </ul>
          <UpgradeButton price={PRICE} />
          <p className="mt-3 text-center text-xs text-(--thread)">
            Paid securely through Razorpay.{" "}
            <Link href="/refunds" className="underline underline-offset-2 hover:text-(--silk)">
              Cancellation &amp; refunds
            </Link>
          </p>
        </section>
      </div>
      <div className="ft-legal mt-6">
        <p>
          Limits reset every day. Fair use applies to keep the service fast for everyone. Fashion Twin is for
          adults 18+. See the <Link href="/terms">Terms</Link>, <Link href="/privacy">Privacy Policy</Link> and{" "}
          <Link href="/refunds">Cancellation &amp; Refund Policy</Link>.
        </p>
      </div>
    </LegalPage>
  );
}
