import type { Metadata } from "next";
import { Fraunces } from "next/font/google";
import { getCurrentUser } from "@/server/auth/guards";
import { logger } from "@/server/logging/logger";
import { MarketingNav } from "@/features/marketing/components/MarketingNav";
import { Hero } from "@/features/marketing/components/Hero";
import { Features } from "@/features/marketing/components/Features";
import {
  Faq,
  FinalCta,
  HowItWorks,
  InsideApp,
  MarketingFooter,
  OurStory,
  ProblemSolution,
  Roles,
} from "@/features/marketing/components/Sections";
import { HashLink } from "@/components/ui/HashLink";
import styles from "@/features/marketing/marketing.module.css";

/** Display serif used by the platform section only (body and the rest of the page stay Poppins). */
const display = Fraunces({
  subsets: ["latin"],
  weight: ["600", "700"],
  style: ["normal", "italic"],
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
    images: [{ url: "/photos/grainhubb-grain-photo-1.jpeg", width: 1920, height: 1280 }],
  },
  twitter: { card: "summary_large_image" },
};

export default async function Home() {
  // Signed-in visitors see the same website; its buttons lead to their own dashboard.
  // If the database is unreachable the public site must still load, so treat that as signed out.
  const user = await getCurrentUser().catch((err) => {
    logger.error({ err }, "homepage could not check the session");
    return null;
  });
  const viewer = user ? { role: user.role } : null;

  return (
    <div className={`${styles.root} ${display.variable}`}>
      <HashLink href="#main" className={styles.skip}>
        Skip to content
      </HashLink>
      <MarketingNav viewer={viewer} />
      <main id="main">
        <Hero viewer={viewer} />
        <ProblemSolution />
        <Features />
        <InsideApp />
        <HowItWorks />
        <Roles />
        <OurStory />
        <Faq />
        <FinalCta viewer={viewer} />
      </main>
      <MarketingFooter viewer={viewer} />
    </div>
  );
}
