import { notFound } from "next/navigation";
import { createClient } from "@supabase/supabase-js";
import { fmtDate } from "@/lib/format";

// "Our committee": public, no sign-in. The database returns only a committee the office switched to public, only current office-bearers
// who agreed to be shown, and only records marked public.
export const dynamic = "force-dynamic";
const ROLE: Record<string, string> = { president: "President", vice_president: "Vice president", secretary: "Secretary", joint_secretary: "Joint secretary", treasurer: "Treasurer", member: "Member", patron: "Patron", other: "" };

async function load(slug: string) {
  if (!/^[a-z0-9][a-z0-9-]{2,60}$/.test(slug)) return null;
  const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { autoRefreshToken: false, persistSession: false }, db: { schema: "alum" } });
  const { data } = await db.rpc("committee_public", { p_slug: slug });
  return data as { name: string; institution: string; description: string | null; members: { name: string; batch_year: number | null; role: string; role_title: string | null; term_start: string; term_end: string | null }[]; records: { kind: string; held_on: string; title: string; resolution_no: string | null; minutes: string | null }[] } | null;
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }) {
  const c = await load((await params).slug);
  return { title: c ? `${c.name} · ${c.institution}` : "Committee" };
}

export default async function PublicCommittee({ params }: { params: Promise<{ slug: string }> }) {
  const c = await load((await params).slug);
  if (!c) notFound();
  return (
    <main className="mx-auto max-w-3xl px-4 py-10">
      <p className="text-[13px] text-cx-muted">{c.institution}</p>
      <h1 className="mt-1 text-[28px] font-semibold leading-9 text-cx-text">{c.name}</h1>
      {c.description && <p className="mt-2 whitespace-pre-line text-[15px] leading-7 text-cx-text-2">{c.description}</p>}
      <h2 className="mt-8 text-[18px] font-semibold text-cx-text">Office-bearers</h2>
      <ul className="mt-3 divide-y divide-cx-line rounded-[10px] border border-cx-line bg-cx-card">
        {c.members.map((m, i) => (
          <li key={i} className="flex flex-wrap items-baseline justify-between gap-2 px-5 py-3">
            <span className="text-[15.5px] font-medium text-cx-text">{m.name}{m.batch_year ? <span className="font-normal text-cx-muted"> (batch of {m.batch_year})</span> : null}</span>
            <span className="text-[14px] text-cx-text-2">{m.role_title ?? ROLE[m.role]}<span className="text-cx-faint"> · term {fmtDate(m.term_start)}{m.term_end ? ` to ${fmtDate(m.term_end)}` : ""}</span></span>
          </li>
        ))}
        {!c.members.length && <li className="px-5 py-6 text-center text-[14px] text-cx-muted">No office-bearers are listed right now.</li>}
      </ul>
      {c.records.length > 0 && (
        <>
          <h2 className="mt-8 text-[18px] font-semibold text-cx-text">Minutes and resolutions</h2>
          <ul className="mt-3 space-y-4">{c.records.map((r, i) => (
            <li key={i} className="rounded-[10px] border border-cx-line bg-cx-card px-5 py-3">
              <p className="text-[15px] font-semibold text-cx-text">{r.resolution_no ? `${r.resolution_no}: ` : ""}{r.title}</p>
              <p className="text-[12.5px] text-cx-faint">{fmtDate(r.held_on)} · {r.kind === "agm" ? "Annual general meeting" : r.kind === "resolution" ? "Resolution" : "Meeting"}</p>
              {r.minutes && <p className="mt-1 whitespace-pre-line text-[14px] leading-6 text-cx-text-2">{r.minutes}</p>}
            </li>))}</ul>
        </>
      )}
    </main>
  );
}
