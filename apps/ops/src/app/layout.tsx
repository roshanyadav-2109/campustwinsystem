import type { Metadata } from "next";
import { Reddit_Sans } from "next/font/google";
import "./globals.css";

const body = Reddit_Sans({ subsets: ["latin"], variable: "--font-body", weight: ["400", "500", "600", "700"], display: "swap" });

export const metadata: Metadata = {
  title: { default: "Eternity Operations", template: "%s · Eternity Operations" },
  description: "Hostels, mess, transport, library, front desk, stores and facilities for campus operations staff.",
  // Nothing here is for search engines.
  robots: { index: false, follow: false },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={body.variable}>
      <body className="min-h-dvh">{children}</body>
    </html>
  );
}
