/**
 * Razorpay Checkout for the Pro plan. The script loads only when someone presses Upgrade, and the
 * card or UPI details go straight to Razorpay; we get back a signed result that the API checks.
 */
import { apiClient, type RazorpaySubscriptionResult } from "@/lib/api/client";

const SCRIPT = "https://checkout.razorpay.com/v1/checkout.js";

interface RazorpayInstance {
  open(): void;
  on(event: "payment.failed", cb: (resp: { error?: { description?: string } }) => void): void;
}
type RazorpayCtor = new (options: Record<string, unknown>) => RazorpayInstance;

let loading: Promise<RazorpayCtor> | null = null;

function loadCheckout(): Promise<RazorpayCtor> {
  const w = window as unknown as { Razorpay?: RazorpayCtor };
  if (w.Razorpay) return Promise.resolve(w.Razorpay);
  loading ??= new Promise<RazorpayCtor>((resolve, reject) => {
    const s = document.createElement("script");
    s.src = SCRIPT;
    s.async = true;
    s.onload = () => (w.Razorpay ? resolve(w.Razorpay) : reject(new Error("Checkout didn't load.")));
    s.onerror = () => {
      loading = null;
      reject(new Error("Couldn't reach Razorpay. Check your connection and try again."));
    };
    document.head.appendChild(s);
  });
  return loading;
}

export type UpgradeOutcome = { kind: "upgraded" } | { kind: "closed" } | { kind: "failed"; message: string };

/** Starts a Pro subscription: create it on the API, pay in Razorpay Checkout, verify on the API. */
export async function upgradeToPro(prefill?: { email?: string | null }): Promise<UpgradeOutcome> {
  const [Razorpay, sub] = await Promise.all([loadCheckout(), apiClient.billingSubscribe()]);
  // a failed attempt keeps Checkout open for a retry, so remember it and settle only on success or close
  let lastFailure: string | null = null;
  const result = await new Promise<RazorpaySubscriptionResult | null>((resolve) => {
    const rzp = new Razorpay({
      key: sub.key_id,
      subscription_id: sub.subscription_id,
      name: "Fashion Twin",
      description: `Pro · ₹${sub.price_inr} a month`,
      prefill: prefill?.email ? { email: prefill.email } : undefined,
      theme: { color: "#0f3d3e" },
      handler: (resp: RazorpaySubscriptionResult) => resolve(resp),
      modal: { ondismiss: () => resolve(null), confirm_close: true },
    });
    rzp.on("payment.failed", (resp) => {
      lastFailure = resp.error?.description || "The payment didn't go through.";
    });
    rzp.open();
  });
  if (result === null) return lastFailure ? { kind: "failed", message: lastFailure } : { kind: "closed" };
  await apiClient.billingVerify(result);
  return { kind: "upgraded" };
}
