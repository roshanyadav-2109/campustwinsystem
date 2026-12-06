import type { Metadata, Viewport } from "next";
import { notFound } from "next/navigation";
import "@/components/talk/talk.css";
import { getTalkEntry } from "./entry";

// TALK's own site (talk<short>.campustwin.org). Always dark; the app draws its own header and sidebar. Only TALK's pages
// are reachable at this address (proxy.ts).
export async function generateMetadata(): Promise<Metadata> {
  const t = await getTalkEntry();
  return { title: t?.entry.name ?? "TALK" };
}
export const viewport: Viewport = { themeColor: "#0f0f0f", colorScheme: "dark" };

export default async function TalkSiteLayout({ children }: { children: React.ReactNode }) {
  const t = await getTalkEntry();
  if (!t) notFound();
  return children;
}
