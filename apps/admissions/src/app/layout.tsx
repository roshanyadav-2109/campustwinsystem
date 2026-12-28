import type { Metadata } from "next";
import { Inter } from "next/font/google";
import "./globals.css";
import "@/phone/pages.css";

const body = Inter({ subsets: ["latin"], variable: "--font-body", weight: ["400", "500", "600", "700"], display: "swap" });

export const metadata: Metadata = {
  title: { default: "Eternity Admissions", template: "%s · Eternity Admissions" },
  description: "Admissions for colleges and universities: enquiries, counsellor follow-ups, applications, selection and offers.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={body.variable}>
      <body className="min-h-dvh">
        {children}
        {process.env.NEXT_PUBLIC_ETERNITY_SANDBOX === "1" && (
          <p className="pointer-events-none fixed bottom-2 left-2 z-50 rounded bg-cx-text px-2 py-0.5 text-[11px] font-medium text-white">Demo</p>
        )}
      </body>
    </html>
  );
}
