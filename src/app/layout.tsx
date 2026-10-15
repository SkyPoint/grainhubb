import type { Metadata, Viewport } from "next";
import { Poppins } from "next/font/google";
import { cookies } from "next/headers";
import { AppProviders } from "@/components/providers/AppProviders";
import { THEME_COOKIE, THEME_INIT_SCRIPT } from "@/theme/constants";
import "./globals.css";

const poppins = Poppins({
  subsets: ["latin"],
  weight: ["300", "400", "500", "600", "700"],
  variable: "--font-poppins",
  display: "swap",
});

export const metadata: Metadata = {
  title: { default: "GrainHubb - Buy. Sell. Ship.", template: "%s | GrainHubb" },
  description:
    "GrainHubb connects farmers, buyers and transportation companies in one grain marketplace.",
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#FFFFFF" },
    { media: "(prefers-color-scheme: dark)", color: "#0F2E23" },
  ],
  width: "device-width",
  initialScale: 1,
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  // The saved choice is server-rendered so returning visitors never see the wrong theme; the
  // inline script covers the first visit (follows the OS setting) before anything paints.
  const saved = (await cookies()).get(THEME_COOKIE)?.value;
  const theme = saved === "dark" ? "dark" : "light";
  return (
    <html lang="en" className={poppins.variable} data-theme={theme} suppressHydrationWarning>
      <head>
        <script
          // text/plain on the client keeps React from warning about a script it re-renders (it never re-runs).
          type={typeof window === "undefined" ? "text/javascript" : "text/plain"}
          suppressHydrationWarning
          dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }}
        />
      </head>
      <body>
        <AppProviders initialTheme={theme}>{children}</AppProviders>
      </body>
    </html>
  );
}
