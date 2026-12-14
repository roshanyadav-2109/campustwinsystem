import type { Metadata, Viewport } from "next";
import { Reddit_Sans, Inter, IBM_Plex_Mono } from "next/font/google";
import "./layers.css"; // first: cascade layer order for Astryx + Tailwind
import "./globals.css";
import "@astryxdesign/core/reset.css";
import "@astryxdesign/core/astryx.css";
import "@/ui/ct.css";
import { getLocale } from "@/i18n/server";
import { I18nProvider } from "@/i18n/provider";
import { getBrand } from "@/lib/brand-server";
import { StaleActionNotice } from "@/components/stale-action-notice";
import { Suspense } from "react";
import { DemoSwitcher } from "@/components/demo-switcher";

// Reddit Sans — a warm, modern grotesque with even colour and clear figures;
// the product's primary UI face.
const body = Reddit_Sans({
  subsets: ["latin"],
  variable: "--font-body",
  weight: ["400", "500", "600", "700"],
  display: "swap",
});

// CampusTwin type (src/ui/ct.css): Inter for everything, titles included (one family, like Semrush),
// IBM Plex Mono for codes (admission, receipt, roll numbers). Reddit Sans stays for the wordmark only.
const ctUi = Inter({ subsets: ["latin"], weight: ["400", "500", "600", "700"], variable: "--ct-font-ui", display: "swap" });
const ctMono = IBM_Plex_Mono({ subsets: ["latin"], weight: ["400", "500"], variable: "--ct-font-mono", display: "swap" });

export async function generateMetadata(): Promise<Metadata> {
  const brand = await getBrand();
  return {
    title: `${brand.shortName} — Student Progress Portal`,
    description: `Continuous student progress and analytics for ${brand.fullName}.`,
    // Added to the iPhone home screen it opens as its own app; the status bar keeps its own strip,
    // so nothing sits under the notch (no full-bleed).
    icons: { apple: "/icons/apple-180.png" },
    appleWebApp: { capable: true, title: brand.shortName, statusBarStyle: "default" },
  };
}

export const viewport: Viewport = { themeColor: "#ffffff" };

// Colocate server rendering with the Supabase project (ap-southeast-1 / Singapore)
// so DB queries don't cross regions.
export const preferredRegion = "sin1";

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const locale = await getLocale();
  return (
    <html lang={locale} className={`${body.variable} ${ctUi.variable} ${ctMono.variable}`}>
      <body className="min-h-dvh antialiased">
        <I18nProvider locale={locale}>{children}</I18nProvider>
        <StaleActionNotice />
        {/* demo builds only: the investor demo's switcher (after the server-side demo check), or the demo badge without it */}
        {process.env.NEXT_PUBLIC_ETERNITY_SANDBOX === "1" && <Suspense fallback={null}><DemoSwitcher /></Suspense>}
      </body>
    </html>
  );
}
