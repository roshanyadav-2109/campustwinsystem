import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getTalkEntry } from "./entry";
import { BASE_DOMAIN } from "@/lib/talk-host";

// TALK's own site (talk<short>.campustwin.org): a small shell with the forum's name and colour, the way back to the
// person's institution, and sign-out. No ERP menu: only TALK's pages are reachable at this address (proxy.ts).
export async function generateMetadata(): Promise<Metadata> {
  const t = await getTalkEntry();
  return { title: t?.entry.name ?? "TALK" };
}

export default async function TalkSiteLayout({ children }: { children: React.ReactNode }) {
  const t = await getTalkEntry();
  if (!t) notFound();
  const { entry } = t;
  const color = entry.color || "#0F6CBD";
  return (
    <div className="min-h-dvh bg-panel">
      <header className="border-b border-hair bg-white" style={{ borderTop: `4px solid ${color}` }}>
        <div className="mx-auto flex h-14 max-w-5xl items-center gap-4 px-4">
          <Link href="/" className="text-[17px] font-semibold text-ink-900">{entry.name}</Link>
          {entry.member && (
            <nav className="flex flex-1 items-center justify-end gap-4 text-[13px]">
              {entry.school && <a href={`https://${entry.school}.${BASE_DOMAIN}/dashboard`} className="text-ink-700 hover:underline">Back to {entry.school_name ?? "the ERP"}</a>}
              <span className="text-ink-500">{entry.person}</span>
              <a href="/auth/signout" className="font-medium text-[#0F6CBD] hover:underline">Sign out</a>
            </nav>
          )}
        </div>
      </header>
      <main className="mx-auto max-w-5xl px-4 py-5">{children}</main>
    </div>
  );
}
