import type { Metadata } from "next";
import { HelpContent } from "@/features/help/HelpContent";
import { requireUser } from "@/server/auth/guards";
import { db } from "@/server/db";
import { sampleKitsEnabled } from "@/server/services/settings";

export const metadata: Metadata = {
  title: "How GrainHubb works",
  description: "Step-by-step guides for farmers, buyers, brokers and trucking companies.",
};
export const dynamic = "force-dynamic";

/**
 * The signed-in version of /help. The proxy rewrites /help here for members, so the address stays
 * /help but the page lives inside the shared layout: the sidebar stays put and only this area loads.
 */
export default async function GuidePage() {
  await requireUser();
  return <HelpContent sampleKits={await sampleKitsEnabled(db)} />;
}
