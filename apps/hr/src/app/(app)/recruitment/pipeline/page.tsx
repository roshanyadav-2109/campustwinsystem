import Link from "next/link";
import { requireEditor } from "@/lib/editor";
import { loose } from "@/lib/loose";
import { fmtDate } from "@/lib/format";
import { STAGES, STAGE_LABEL, STAGE_TONE } from "@/lib/recruit";
import { PageHeader, Section, Empty, Kpi, kpiStrip, Status, Table, td, inputBase, btnGhost } from "@/components/ui";
import { drainFiles } from "../actions";

export const metadata = { title: "Candidates" };

type Row = { id: number; stage: string; stage_changed_at: string; created_at: string; opening_id: number; applicant_id: number };

export default async function Pipeline({ searchParams }: { searchParams: Promise<{ stage?: string; opening?: string }> }) {
  const sp = await searchParams;
  const ctx = await requireEditor();
  const db = loose(ctx.db);
  const org = ctx.org.id;
  await drainFiles();   // files of candidates the database has already removed

  let q = db.from("application").select("id, stage, stage_changed_at, created_at, opening_id, applicant_id").eq("org_id", org).order("created_at", { ascending: false }).limit(300);
  if (sp.stage && STAGE_LABEL[sp.stage]) q = q.eq("stage", sp.stage);
  if (sp.opening && /^\d+$/.test(sp.opening)) q = q.eq("opening_id", Number(sp.opening));
  const [{ data: apps }, { data: counts }, { data: openings }] = await Promise.all([
    q,
    db.from("application").select("stage").eq("org_id", org).limit(5000),
    db.from("opening").select("id, title, status").eq("org_id", org).order("created_at", { ascending: false }).limit(200),
  ]);
  const rows = (apps ?? []) as Row[];
  const ids = [...new Set(rows.map((r) => r.applicant_id))];
  const { data: people } = ids.length ? await db.from("applicant").select("id, full_name, email, experience_years").in("id", ids) : { data: [] };
  const who = new Map<number, { full_name: string; email: string; experience_years: number | null }>((people ?? []).map((p: { id: number; full_name: string; email: string; experience_years: number | null }) => [p.id, p]));
  const title = new Map<number, string>((openings ?? []).map((o: { id: number; title: string }) => [o.id, o.title]));
  const by: Record<string, number> = {};
  for (const c of (counts ?? []) as { stage: string }[]) by[c.stage] = (by[c.stage] ?? 0) + 1;
  const live = ["applied", "screening", "shortlisted", "interview", "selected", "offered"].reduce((n, s) => n + (by[s] ?? 0), 0);

  return (
    <div>
      <PageHeader title="Candidates" sub="Everyone who applied, by stage" />
      <div className={kpiStrip}>
        <Kpi label="In the process" value={live} />
        <Kpi label="Interview" value={by.interview ?? 0} />
        <Kpi label="Selected or offered" value={(by.selected ?? 0) + (by.offered ?? 0)} />
        <Kpi label="Hired" value={by.hired ?? 0} />
      </div>
      <form className="mb-3 flex flex-wrap items-center gap-2" method="get">
        <select name="stage" defaultValue={sp.stage ?? ""} className={inputBase} aria-label="Stage">
          <option value="">Every stage</option>
          {STAGES.map(([v, l]) => <option key={v} value={v}>{l}{by[v] ? ` (${by[v]})` : ""}</option>)}
        </select>
        <select name="opening" defaultValue={sp.opening ?? ""} className={inputBase} aria-label="Opening">
          <option value="">Every opening</option>
          {(openings ?? []).map((o: { id: number; title: string }) => <option key={o.id} value={o.id}>{o.title}</option>)}
        </select>
        <button type="submit" className={btnGhost}>Show</button>
      </form>
      <Section flush>
        {rows.length ? (
          <Table head={[{ label: "Candidate" }, { label: "Post" }, { label: "Experience" }, { label: "Applied" }, { label: "Stage" }]}>
            {rows.map((r) => {
              const p = who.get(r.applicant_id);
              return (
                <tr key={r.id} className="border-t border-cx-line">
                  <td className={td}>
                    <Link href={`/recruitment/applications/${r.id}`} className="font-medium text-cx-text hover:underline">{p?.full_name ?? "Candidate"}</Link>
                    <p className="text-[12.5px] text-cx-muted">{p?.email}</p>
                  </td>
                  <td className={td}>{title.get(r.opening_id) ?? ""}</td>
                  <td className={td}>{p?.experience_years != null ? `${p.experience_years} years` : ""}</td>
                  <td className={td}>{fmtDate(r.created_at.slice(0, 10))}</td>
                  <td className={td}><Status tone={STAGE_TONE[r.stage] ?? "off"}>{STAGE_LABEL[r.stage] ?? r.stage}</Status></td>
                </tr>
              );
            })}
          </Table>
        ) : <Empty>No candidates yet. Share your careers page, or add a candidate from an opening.</Empty>}
      </Section>
    </div>
  );
}
