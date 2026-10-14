/**
 * Runs once when a server instance starts. Warms the homepage's marketplace snapshot in the
 * background (it must not block start-up, and any failure is harmless: the page falls back to
 * labelled examples).
 */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  try {
    const { warmSnapshot } = await import("@/features/marketing/snapshot-cache");
    warmSnapshot();
  } catch {
    // Optional optimisation only.
  }
}
