import type { Metadata } from "next";
import Link from "next/link";
import { LegalPage } from "@/components/landing/LegalPage";

export const metadata: Metadata = {
  title: "Contact us · Fashion Twin",
  description: "How to reach the Fashion Twin team about your account, a payment or your data.",
};

// Placeholders in [brackets] must be replaced with the seller's real details before launch.
const Ph = ({ children }: { children: React.ReactNode }) => <span className="ft-ph">[{children}]</span>;

const TOPICS = [
  {
    title: "A payment or Pro",
    body: "Double charges, a renewal you didn't expect, or Pro not showing after you paid. Add the Razorpay payment ID (pay_…) if you have it.",
    link: { href: "/refunds", label: "Cancellation & Refund Policy" },
  },
  {
    title: "Your account or closet",
    body: "Sign-in trouble, a photo that won't upload, tags that came out wrong, or something that looks broken.",
    link: { href: "/home", label: "Open the app" },
  },
  {
    title: "Your data",
    body: "Download or delete your data. You can delete everything yourself from Profile at any time.",
    link: { href: "/privacy", label: "Privacy Policy" },
  },
] as const;

export default function ContactPage() {
  return (
    <LegalPage title="Contact us" updated="31 December 2026">
      <p>
        Write to us and a person reads it. We reply within 2 working days, usually sooner. Please email from
        the address you use for Fashion Twin so we can find your account.
      </p>

      <h2>Email</h2>
      <p>
        <Ph>support email</Ph>
      </p>

      <h2>What to write about</h2>
      <ul>
        {TOPICS.map((t) => (
          <li key={t.title}>
            <strong>{t.title}:</strong> {t.body} <Link href={t.link.href}>{t.link.label}</Link>.
          </li>
        ))}
      </ul>

      <h2>Business details</h2>
      <p>
        Fashion Twin is run by <Ph>Company name</Ph>.
        <br />
        Registered address: <Ph>Registered address</Ph>
        <br />
        Phone: <Ph>Phone number</Ph> (Monday to Friday, 10:00–18:00 IST)
      </p>

      <h2>Grievance officer</h2>
      <p>
        Under the Information Technology Rules, 2021 and the Consumer Protection (E-Commerce) Rules, 2020, you
        can raise a complaint with our grievance officer. We acknowledge it within 24 hours and resolve it
        within 15 days.
      </p>
      <p>
        <Ph>Grievance officer name</Ph>, <Ph>grievance email</Ph>, <Ph>Registered address</Ph>
      </p>
    </LegalPage>
  );
}
