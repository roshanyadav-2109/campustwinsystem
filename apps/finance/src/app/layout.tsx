import type { Metadata } from "next";
import { Reddit_Sans } from "next/font/google";
import "./globals.css";
import { Suspense } from "react";
import { DemoSwitcher } from "@/components/demo-switcher";

const body = Reddit_Sans({ subsets: ["latin"], variable: "--font-body", weight: ["400", "500", "600", "700"], display: "swap" });

export const metadata: Metadata = {
  title: { default: "Eternity Finance", template: "%s · Eternity Finance" },
  description: "Accounts, GST invoices, receipts and reports for your organisation.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={body.variable}>
      <body className="min-h-dvh">{children}{process.env.NEXT_PUBLIC_ETERNITY_SANDBOX === "1" && (
        // demo builds only: the investor demo's switcher (after the server-side demo check), or the demo badge without it
        <Suspense fallback={null}><DemoSwitcher here="finance" /></Suspense>
      )}</body>
    </html>
  );
}
