import type { Metadata } from "next";
import { Reddit_Sans } from "next/font/google";
import "./globals.css";

const body = Reddit_Sans({ subsets: ["latin"], variable: "--font-body", weight: ["400", "500", "600", "700"], display: "swap" });

export const metadata: Metadata = {
  title: { default: "Eternity HR", template: "%s · Eternity HR" },
  description: "People, attendance and leave for your organisation.",
  // Everything is hidden from search engines unless a page says otherwise: only the product page and the public careers pages opt in.
  robots: { index: false, follow: false },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={body.variable}>
      <body className="min-h-dvh">{children}{process.env.NEXT_PUBLIC_ETERNITY_SANDBOX === "1" && (
        <a href={`https://console${process.env.NEXT_PUBLIC_HOST_SUFFIX || ""}.${process.env.NEXT_PUBLIC_BASE_DOMAIN || "campustwin.org"}/sandbox`}
          className="fixed bottom-2 left-2 z-[9999] rounded bg-amber-400 px-2 py-0.5 text-[11px] font-semibold text-black shadow print:hidden">DEMO · test data · nothing is sent</a>
      )}</body>
    </html>
  );
}
