import type { Metadata } from "next";
import Link from "next/link";
import { LegalPage } from "@/components/landing/LegalPage";

export const metadata: Metadata = {
  title: "Terms of Service · Fashion Twin",
  description: "The rules for using Fashion Twin.",
};

// Placeholders in [brackets] must be replaced with the seller's real details before launch.
const Ph = ({ children }: { children: React.ReactNode }) => <span className="ft-ph">[{children}]</span>;

export default function TermsPage() {
  return (
    <LegalPage title="Terms of Service" updated="27 December 2026">
      <p>
        These terms are an agreement between you and <Ph>Company name</Ph>, <Ph>Registered address</Ph>
        (&ldquo;we&rdquo;), for the Fashion Twin website and app. By creating an account or using Fashion Twin
        you accept them. If you don&rsquo;t agree, please don&rsquo;t use the service.
      </p>

      <h2>1. Who can use it</h2>
      <p>You must be 18 or older and able to enter a binding contract. One person per account; keep your sign-in secure.</p>

      <h2>2. What Fashion Twin does</h2>
      <p>
        Fashion Twin helps you catalogue your own clothes, recreate looks from screenshots using what you
        own, score outfits, get stylist suggestions and preview outfits on a photo of yourself. Features may
        change while we improve the service.
      </p>

      <h2>3. AI results are suggestions</h2>
      <p>
        Garment detection, matches, scores, explanations and try-on images are produced by AI and rules. They
        can be wrong. Try-on images are previews: they do not guarantee fit, size, colour or how a garment
        will look in person. Use your own judgement before buying anything.
      </p>

      <h2>4. Your content</h2>
      <ul>
        <li>You keep ownership of the photos and other content you upload.</li>
        <li>You give us a limited permission to store and process that content only to provide the service to you. This ends when you delete it.</li>
        <li>Only upload photos you have the right to use. Try-on photos must be of you, or of someone who has clearly agreed.</li>
        <li>Screenshots from other sites stay subject to their owners&rsquo; rights; Fashion Twin uses them only privately, to match against your closet.</li>
      </ul>

      <h2>5. Acceptable use</h2>
      <p>Don&rsquo;t use Fashion Twin to:</p>
      <ul>
        <li>upload nudity, sexual content, content involving minors, or images of anyone without their consent;</li>
        <li>create misleading or harmful images of real people;</li>
        <li>break the law, infringe others&rsquo; rights, or attack, overload or reverse-engineer the service;</li>
        <li>resell or automate access to the service without our written permission.</li>
      </ul>
      <p>We may suspend accounts that break these rules.</p>

      <h2>6. Plans and limits</h2>
      <p>
        Fashion Twin has a free plan with daily limits on AI features, and a Pro plan with higher limits for
        ₹199 a month. See <Link href="/pricing">Pricing</Link> for the current limits.
      </p>
      <p>
        Pro is paid monthly in advance through Razorpay by UPI Autopay or card, and renews automatically
        each month until you cancel. You can cancel any time from your profile; you keep Pro until the end
        of the month you have paid for and are not charged again. If a renewal fails, Razorpay retries it for
        a few days; if it still fails, your account moves back to the free plan. Payments already made are not
        refunded except where the law requires or where we fail to provide the service; the{" "}
        <Link href="/refunds">Cancellation &amp; Refund Policy</Link> lists exactly when we refund. We will tell you
        before any change to the price, and it applies only from your next renewal after the notice.
        Questions about a payment: <Ph>support email</Ph>.
      </p>

      <h2>7. Privacy</h2>
      <p>
        How we handle your data is described in the <Link href="/privacy">Privacy Policy</Link>, which is part
        of these terms.
      </p>

      <h2>8. Availability and changes</h2>
      <p>
        We work to keep Fashion Twin running but can&rsquo;t promise it will always be available or error-free,
        especially during the beta. We may change or discontinue features, and will give notice of changes to
        these terms that materially affect you.
      </p>

      <h2>9. Ending your account</h2>
      <p>You can delete your account at any time from your profile. We may close accounts that break these terms.</p>

      <h2>10. Liability</h2>
      <p>
        The service is provided &ldquo;as is&rdquo;. To the extent the law allows, we are not liable for indirect or
        consequential losses, or for purchases you make based on suggestions, and our total liability is
        limited to the amount you paid us in the 12 months before the claim (or ₹<Ph>1,000</Ph> if you paid nothing).
        Nothing here limits rights you have under consumer protection law.
      </p>

      <h2>11. Governing law</h2>
      <p>
        These terms are governed by the laws of India. Courts in <Ph>City</Ph> have jurisdiction, subject to any
        consumer rights to bring claims where you live.
      </p>

      <h2>12. Contact</h2>
      <p><Ph>Company name</Ph>, <Ph>Registered address</Ph>, <Ph>Contact email</Ph>.</p>
    </LegalPage>
  );
}
