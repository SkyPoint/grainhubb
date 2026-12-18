import type { Metadata } from "next";
import { LegalPage } from "@/features/legal/LegalPage";
import { TERMS_INTRO, TERMS_SECTIONS } from "@/features/legal/content";

export const metadata: Metadata = {
  title: "Terms & Conditions",
  description: "The terms that govern your use of the GrainHubb marketplace.",
};

export default function TermsPage() {
  return (
    <LegalPage
      title="GrainHubb Terms & Conditions"
      intro={TERMS_INTRO}
      sections={TERMS_SECTIONS}
      current="terms"
      other={{
        href: "/privacy",
        label: "Read our Privacy Policy",
        blurb: "How we collect, use and share your information.",
      }}
    />
  );
}
