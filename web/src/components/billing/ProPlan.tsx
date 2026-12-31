"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Crown, Loader2 } from "lucide-react";
import { API_CONFIGURED, ApiError, apiClient, type BillingStatus } from "@/lib/api/client";
import { track } from "@/lib/analytics";
import { celebrate } from "@/lib/fx";

const longDate = (iso: string | null) =>
  iso ? new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "long", year: "numeric" }) : null;

function useBilling() {
  const [status, setStatus] = useState<BillingStatus | null>(null);
  const [loaded, setLoaded] = useState(false);
  const refresh = useCallback(async () => {
    if (!API_CONFIGURED) return setLoaded(true);
    try {
      setStatus(await apiClient.billingMe());
    } catch {
      setStatus(null);
    } finally {
      setLoaded(true);
    }
  }, []);
  useEffect(() => {
    void refresh();
  }, [refresh]);
  return { status, loaded, refresh };
}

type Msg = { text: string; tone: "ok" | "error"; signIn?: boolean } | null;

async function runUpgrade(from: string, onDone: () => Promise<void>, setMsg: (m: Msg) => void, origin: Element | null) {
  track("pro_checkout_opened", { from });
  try {
    const { upgradeToPro } = await import("@/lib/razorpay");
    const out = await upgradeToPro();
    if (out.kind === "upgraded") {
      track("pro_upgraded");
      celebrate(origin, 24);
      setMsg({ text: "Welcome to Pro. Your higher limits are on now.", tone: "ok" });
      await onDone();
    } else if (out.kind === "failed") {
      setMsg({ text: `${out.message} You haven't been charged.`, tone: "error" });
    }
  } catch (err) {
    if (err instanceof ApiError && err.status === 401) {
      setMsg({ text: "Sign in first, so Pro stays with your account.", tone: "error", signIn: true });
    } else if (err instanceof ApiError && err.status === 409) {
      setMsg({ text: "You're already on Pro.", tone: "ok" });
      await onDone();
    } else {
      setMsg({ text: err instanceof Error ? err.message : "Couldn't start the payment.", tone: "error" });
    }
  }
}

/** The Pro call to action on the pricing page (dark marketing theme). */
export function UpgradeButton({ price }: { price: number }) {
  const { status, loaded, refresh } = useBilling();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<Msg>(null);
  const ref = useRef<HTMLButtonElement | null>(null);

  const base = "mt-8 inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-full font-semibold";
  if (!loaded) return <span className={`${base} border border-(--silk)/30 text-(--silk)/60`}><Loader2 className="h-4 w-4 animate-spin" /></span>;
  if (status?.plan === "pro") {
    return (
      <Link href="/profile" className={`${base} border border-(--zari)/70 text-(--zari-hi)`}>
        <Crown className="h-4 w-4" /> You&rsquo;re on Pro · manage plan
      </Link>
    );
  }
  if (!status?.available) {
    return (
      <span aria-disabled="true" className={`${base} border border-(--silk)/40 text-(--silk)/70`}>
        Coming soon
      </span>
    );
  }
  return (
    <div>
      <button
        ref={ref}
        type="button"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          setMsg(null);
          await runUpgrade("pricing", refresh, setMsg, ref.current);
          setBusy(false);
        }}
        className={`${base} bg-(--zari) text-(--sindoor-night) hover:bg-(--zari-hi) disabled:opacity-60`}
      >
        {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Crown className="h-4 w-4" />}
        Go Pro · ₹{price} a month
      </button>
      {msg && (
        <p role="status" className={`mt-3 text-sm ${msg.tone === "ok" ? "text-(--zari-hi)" : "text-(--silk)"}`}>
          {msg.text}{" "}
          {msg.signIn && (
            <Link href="/profile" className="underline">
              Sign in
            </Link>
          )}
        </p>
      )}
      <p className="mt-3 text-xs text-(--thread)">
        Pay by UPI Autopay or card through Razorpay. Cancel any time; you keep Pro until the month you paid for ends.
      </p>
    </div>
  );
}

/** Plan summary on Profile: upgrade, see renewal date, or cancel at the end of the month. */
export function PlanCard() {
  const { status, loaded, refresh } = useBilling();
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [msg, setMsg] = useState<Msg>(null);
  const ref = useRef<HTMLButtonElement | null>(null);
  if (!loaded || !status) return null;

  const pro = status.plan === "pro";
  const end = longDate(status.current_end);
  return (
    <section aria-label="Your plan" className="rounded-2xl border border-zinc-200 bg-white p-4">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="flex items-center gap-1.5 text-sm font-semibold text-zinc-950">
            {pro && <Crown className="h-4 w-4 text-amber-500" aria-hidden />} {pro ? "Pro" : "Free"} plan
          </p>
          <p className="mt-0.5 text-xs text-zinc-500">
            {pro
              ? status.cancel_at_cycle_end
                ? `Cancelled. Pro stays on until ${end ?? "the end of this month"}.`
                : status.status === "pending"
                  ? "Your last renewal didn't go through. Razorpay will retry; check your UPI or card."
                  : end
                    ? `Renews on ${end} for ₹${status.price_inr}.`
                    : `₹${status.price_inr} a month.`
              : `${status.limits.tryon} try-ons and ${status.limits.stylist_suggest} stylist questions a day.`}
          </p>
        </div>
        {!pro && status.available && (
          <button
            ref={ref}
            type="button"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              setMsg(null);
              await runUpgrade("profile", refresh, setMsg, ref.current);
              setBusy(false);
            }}
            className="inline-flex min-h-[40px] shrink-0 items-center gap-1.5 rounded-xl bg-zinc-950 px-3 text-xs font-semibold text-white disabled:opacity-60"
          >
            {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Crown className="h-3.5 w-3.5" />} Go Pro · ₹{status.price_inr}
          </button>
        )}
      </div>
      {pro && (
        <p className="mt-2 text-[11px] text-zinc-500">
          Today&rsquo;s limits: {status.limits.garment_analyze} closet photos, {status.limits.tryon} try-ons,{" "}
          {status.limits.stylist_suggest} stylist questions, {status.limits.inspiration_recreate} recreates.
        </p>
      )}
      {pro && !status.cancel_at_cycle_end && (
        <div className="mt-3">
          {confirming ? (
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs text-zinc-700">Cancel Pro? You keep it until {end ?? "the month ends"}.</span>
              <button
                type="button"
                disabled={busy}
                onClick={async () => {
                  setBusy(true);
                  try {
                    await apiClient.billingCancel();
                    track("pro_cancelled");
                    setMsg({ text: "Cancelled. You won't be charged again.", tone: "ok" });
                    await refresh();
                  } catch (err) {
                    setMsg({ text: err instanceof Error ? err.message : "Couldn't cancel right now.", tone: "error" });
                  } finally {
                    setBusy(false);
                    setConfirming(false);
                  }
                }}
                className="min-h-[36px] rounded-lg bg-zinc-950 px-3 text-xs font-semibold text-white disabled:opacity-60"
              >
                Yes, cancel
              </button>
              <button type="button" onClick={() => setConfirming(false)} className="min-h-[36px] rounded-lg px-3 text-xs font-semibold text-zinc-700">
                Keep Pro
              </button>
            </div>
          ) : (
            <button type="button" onClick={() => setConfirming(true)} className="text-xs font-semibold text-zinc-600 underline">
              Cancel Pro
            </button>
          )}
        </div>
      )}
      {msg && (
        <p role="status" className={`mt-2 text-xs ${msg.tone === "ok" ? "text-emerald-700" : "text-red-700"}`}>
          {msg.text}
        </p>
      )}
    </section>
  );
}
