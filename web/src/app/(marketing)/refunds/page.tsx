import type { Metadata } from "next";
import Link from "next/link";
import { LegalPage } from "@/components/landing/LegalPage";

export const metadata: Metadata = {
  title: "Cancellation & Refund Policy · Fashion Twin",
  description: "How to cancel Fashion Twin Pro, when you get a refund, and how Pro is delivered.",
};

// Placeholders in [brackets] must be replaced with the seller's real details before launch.
const Ph = ({ children }: { children: React.ReactNode }) => <span className="ft-ph">[{children}]</span>;

export default function RefundsPage() {
  return (
    <LegalPage title="Cancellation & Refund Policy" updated="31 December 2026">
      <p>
        This policy covers Fashion Twin Pro, our ₹199-a-month plan. The free plan costs nothing, so there is
        nothing to cancel or refund. It is part of our <Link href="/terms">Terms of Service</Link>.
      </p>

      <h2>1. Cancelling Pro</h2>
      <p>
        You can cancel any time from <Link href="/profile">Profile</Link> › <strong>Cancel Pro</strong>. There
        is no fee and no notice period. Cancelling stops all future charges straight away, and you keep Pro
        until the end of the month you have already paid for. After that your account moves to the free plan.
        Your closet, outfits and looks stay as they are.
      </p>
      <p>
        Pro renews through a UPI Autopay or card mandate. Cancelling in Fashion Twin also cancels that mandate
        with Razorpay, so you don&rsquo;t need to do anything in your banking app. If you would rather revoke
        it there, that works too and has the same effect.
      </p>

      <h2>2. When we refund</h2>
      <p>Pro is a monthly plan that starts working as soon as you pay, so we don&rsquo;t refund part-used months. We do refund in full when:</p>
      <ul>
        <li>you were charged twice for the same month;</li>
        <li>you were charged after you had cancelled;</li>
        <li>you paid but your account never moved to Pro, and we couldn&rsquo;t fix it within 48 hours of you telling us;</li>
        <li>Pro features were unavailable for more than 3 days in a row in a paid month because of a fault on our side (refunded for that month);</li>
        <li>the law requires a refund.</li>
      </ul>
      <p>
        If something went wrong that isn&rsquo;t on this list, write to us anyway. We look at every case.
      </p>

      <h2>3. How to ask for a refund</h2>
      <p>
        Email <Ph>support email</Ph> from the address on your account within 30 days of the charge. Include
        the date and amount, and the Razorpay payment ID if you have it (it starts with <code>pay_</code> and
        is in the receipt Razorpay emailed you). We reply within 2 working days.
      </p>

      <h2>4. How refunds are paid</h2>
      <p>
        Approved refunds go back to the same UPI account or card you paid with, through Razorpay. We start the
        refund within 2 working days of approving it; your bank usually shows it within 5–7 working days after
        that. We can&rsquo;t refund to a different account or in cash.
      </p>

      <h2>5. Delivery of the service</h2>
      <p>
        Fashion Twin is an online service; nothing is shipped. Pro is delivered to your account straight after
        a successful payment: the higher daily limits apply at once, and Profile shows Pro with its renewal
        date. If it doesn&rsquo;t show within 15 minutes, contact us (see section 3).
      </p>

      <h2>6. Price changes</h2>
      <p>
        If the Pro price changes, we tell you by email at least 7 days before your next renewal. The new price
        applies only from that renewal, and you can cancel before it.
      </p>

      <h2>7. Contact</h2>
      <p>
        <Ph>Company name</Ph>, <Ph>Registered address</Ph>. Email <Ph>support email</Ph>. More ways to reach
        us are on the <Link href="/contact">Contact</Link> page.
      </p>
    </LegalPage>
  );
}
