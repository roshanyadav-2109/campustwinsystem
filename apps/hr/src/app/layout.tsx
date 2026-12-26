import type { Metadata } from "next";
import { Inter } from "next/font/google";
import "./globals.css";
import { Suspense } from "react";
import { DemoSwitcher } from "@/components/demo-switcher";

const body = Inter({ subsets: ["latin"], variable: "--font-body", display: "swap" }); // the iOS look: Apple devices use their own San Francisco (globals.css), others Inter, its closest free match

export const metadata: Metadata = {
  title: { default: "Eternity HR", template: "%s | Eternity HR" },
  description: "People, attendance and leave for your organisation.",
  // Everything is hidden from search engines unless a page says otherwise: only the product page and the public careers pages opt in.
  robots: { index: false, follow: false },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={body.variable}>
      <body className="min-h-dvh">{children}{process.env.NEXT_PUBLIC_ETERNITY_SANDBOX === "1" && (
        // demo builds only: the investor demo's switcher (after the server-side demo check), or the demo badge without it
        <Suspense fallback={null}><DemoSwitcher here="hr" /></Suspense>
      )}</body>
    </html>
  );
}
