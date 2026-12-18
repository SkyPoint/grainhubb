import type { Metadata } from "next";
import { LegalPage } from "@/features/legal/LegalPage";
import { PRIVACY_INTRO, PRIVACY_SECTIONS } from "@/features/legal/content";

export const metadata: Metadata = {
  title: "Privacy Policy",
  description: "How GrainHubb collects, uses and shares personal information.",
};

export default function PrivacyPage() {
  return (
    <LegalPage
      title="GrainHubb Privacy Policy"
      intro={PRIVACY_INTRO}
      sections={PRIVACY_SECTIONS}
      leadIns
      current="privacy"
      other={{
        href: "/terms",
        label: "Read our Terms & Conditions",
        blurb: "The rules for using the GrainHubb marketplace.",
      }}
    />
  );
}
