import type { Metadata } from "next";
import { LegalPage } from "@/components/landing/LegalPage";
import { UnsubscribeForm } from "./UnsubscribeForm";

export const metadata: Metadata = {
  title: "Unsubscribe · Fashion Twin",
  robots: { index: false, follow: false },
};

export default function UnsubscribePage() {
  return (
    <LegalPage title="Unsubscribe" prose={false}>
      <UnsubscribeForm />
    </LegalPage>
  );
}
