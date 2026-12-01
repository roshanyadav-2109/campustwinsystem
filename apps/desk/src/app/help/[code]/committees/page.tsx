import { notFound } from "next/navigation";
import { publicDb, isCode } from "@/lib/public";
import { KIND_LABEL, ROLE_LABEL, ruleText } from "@/lib/statute";
import { fmtDate } from "@/lib/format";

export const metadata = { title: "Grievance committees" };
export const dynamic = "force-dynamic";

type Item = { name: string; kind: string; campus: string | null; email: string | null; phone: string | null; address: string | null; term_from: string | null; term_to: string | null;
  members: { name: string; role: string; email: string | null; phone: string | null }[];
  process: { step: string; days: number | null; kind: string; verified: boolean; as_of: string }[] | null };

// Public disclosure: committees, members, how to complain and the timelines (each part shown only when the institution switched it on).
export default async function PublicCommittees({ params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  if (!isCode(code)) notFound();
  const db = publicDb();
  const { data } = await db.rpc("public_committees", { p_code: code });
  if (!data) notFound();
  const list = (data.committees ?? []) as Item[];
  return (
    <div className="flex min-h-dvh flex-col">
      <header className="flex h-12 items-center bg-cx-bar px-4 text-white"><span className="text-[15px] font-semibold">{data.institution ?? "Help"}</span><span className="ml-2 text-[13px] text-white/60">Grievance committees</span></header>
      <main className="mx-auto w-full max-w-[860px] space-y-5 px-4 pb-16 pt-8">
        <h1 className="text-[24px] font-semibold leading-8 text-cx-text">Where to take a grievance</h1>
        <p className="text-[14px] text-cx-text-2">You can raise a complaint on the <a className="font-medium text-cx-link hover:underline" href={`/help/${code}`}>help page</a>. Complaints to these committees are handled in confidence where the law requires it, and you can follow yours with the link you receive.</p>
        {list.length === 0 && <p className="text-[14px] text-cx-muted">No committees are listed yet.</p>}
        {list.map((c) => (
          <section key={c.name} className="rounded-[10px] border border-cx-line bg-cx-card p-5">
            <h2 className="text-[17px] font-semibold text-cx-text">{c.name}</h2>
            <p className="text-[13px] text-cx-muted">{KIND_LABEL[c.kind]}{c.campus ? `, ${c.campus}` : ""}{c.term_to ? `, term to ${fmtDate(c.term_to)}` : ""}</p>
            {(c.email || c.phone || c.address) && <p className="mt-2 text-[14px] text-cx-text-2">{[c.address, c.email, c.phone].filter(Boolean).join(", ")}</p>}
            {c.members.length > 0 && <ul className="mt-3 space-y-0.5 text-[14px] text-cx-text-2">{c.members.map((m) => <li key={m.name + m.role}>{m.name}, {ROLE_LABEL[m.role] ?? m.role}{m.email ? `, ${m.email}` : ""}{m.phone ? `, ${m.phone}` : ""}</li>)}</ul>}
            {c.process && c.process.length > 0 && (
              <div className="mt-3"><h3 className="text-[14px] font-medium text-cx-text">How a complaint is handled</h3>
                <ol className="mt-1 list-decimal space-y-0.5 pl-5 text-[14px] text-cx-text-2">{c.process.map((p) => <li key={p.step}>{p.step}{p.days != null ? `: within ${ruleText(p.days, p.kind)}` : ""}</li>)}</ol>
                <p className="mt-1 text-[12px] text-cx-faint">Timelines as of {fmtDate(c.process[0]?.as_of)}.</p></div>
            )}
          </section>
        ))}
      </main>
    </div>
  );
}
