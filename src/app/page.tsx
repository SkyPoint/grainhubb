import type { Metadata } from "next";
import { Fraunces } from "next/font/google";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/server/auth/guards";
import { ROLE_HOME } from "@/lib/permissions/roles";
import { MarketingNav } from "@/features/marketing/components/MarketingNav";
import { Hero } from "@/features/marketing/components/Hero";
import { Features } from "@/features/marketing/components/Features";
import {
  Faq,
  FinalCta,
  HowItWorks,
  MarketingFooter,
  ProblemSolution,
  Roles,
} from "@/features/marketing/components/Sections";
import styles from "@/features/marketing/marketing.module.css";

/** Display serif used by the platform section only (body and the rest of the page stay Poppins). */
const display = Fraunces({
  subsets: ["latin"],
  weight: ["600", "700"],
  variable: "--font-display",
  display: "swap",
});

export const metadata: Metadata = {
  title: { absolute: "GrainHubb | Buy, sell and ship grain on one marketplace" },
  description:
    "GrainHubb connects farmers, buyers and trucking companies. Farmers list their grain, buyers purchase it or make an offer, and truckers bid to haul it.",
  alternates: { canonical: "/" },
  openGraph: {
    title: "GrainHubb | Buy, sell and ship grain",
    description: "The marketplace where farmers, buyers and trucking companies meet.",
    type: "website",
    images: [{ url: "/photos/grain-hero.webp", width: 1920, height: 1280 }],
  },
  twitter: { card: "summary_large_image" },
};

export default async function Home() {
  // SRS 10.1: "/" routes an authenticated account to its role dashboard.
  const user = await getCurrentUser();
  if (user) redirect(ROLE_HOME[user.role]);

  return (
    <div className={`${styles.root} ${display.variable}`}>
      <a href="#main" className={styles.skip}>
        Skip to content
      </a>
      <MarketingNav />
      <main id="main">
        <Hero />
        <ProblemSolution />
        <Features />
        <HowItWorks />
        <Roles />
        <Faq />
        <FinalCta />
      </main>
      <MarketingFooter />
    </div>
  );
}
