import type { Metadata } from "next";
import { createClient } from "@supabase/supabase-js";
import { SUPABASE_URL, SUPABASE_ANON_KEY } from "@/lib/supabase/config";
import { PortfolioView, type ViewItem } from "@/components/portfolio/portfolio-view";
import { day } from "@/components/graduation/bits";

// A student's portfolio opened from a share link the student made (no sign-in). Shows only the items the
// student set to "Shared by link"; the database refuses withdrawn and expired links.
export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Student portfolio", robots: { index: false, follow: false } };

type Shared = { student_name: string; school_name: string; school_place: string | null; expires_at: string; items: (ViewItem & { verified_on: string | null })[] };

export default async function SharedPortfolioPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const anon = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, { auth: { persistSession: false } });
  const { data } = /^[a-f0-9]{48}$/.test(token) ? await anon.rpc("portfolio_by_token" as never, { p_token: token } as never) : { data: null };
  const p = data as Shared | null;
  if (!p) {
    return (
      <main className="mx-auto max-w-lg px-6 py-16">
        <p className="text-[12px] font-medium text-ink-500">CampusTwin portfolio</p>
        <h1 className="mt-2 text-[22px] font-semibold text-ink-900">This link doesn&apos;t work</h1>
        <p className="mt-1 text-[14px] text-ink-700">It may have expired or been withdrawn by the student. Ask them for a new link.</p>
      </main>
    );
  }
  return (
    <main className="mx-auto max-w-3xl px-6 py-10">
      <p className="text-[12px] font-medium text-ink-500">CampusTwin portfolio</p>
      <h1 className="mt-1 text-[22px] font-semibold text-ink-900">{p.student_name}</h1>
      <p className="text-[14px] text-ink-700">{p.school_name}{p.school_place ? `, ${p.school_place}` : ""}</p>
      <p className="mb-6 mt-1 text-[12px] text-muted">Shared by the student. This link works until {day(p.expires_at)}. Items marked verified were checked by the institution.</p>
      <PortfolioView items={p.items} empty="The student has not shared any items yet."
        fileSlot={(it) => <a href={`/verify/portfolio/${token}/file/${it.id}`} target="_blank" rel="noopener noreferrer" className="text-[#0b57d0] hover:underline">{it.file_name ? `Open ${it.file_name}` : "Open file"}</a>} />
    </main>
  );
}
