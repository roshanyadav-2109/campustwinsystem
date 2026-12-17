import Link from "next/link";
import { requireOffice } from "@/lib/context";
import { loose } from "@/lib/loose";
import { programmesOf, sourcesOf, peopleOf } from "@/lib/data";
import { STAGES, STAGE_NAME, phoneText, when, isPast } from "@/lib/leads";
import { logAccess } from "@/lib/access";
import { PageHeader, Section, Table, td, Empty, inputBase, btnGhost, btnPrimary, linkCls } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { assignLeads } from "./actions";

export const metadata = { title: "All enquiries" };
export const dynamic = "force-dynamic";

type Row = {
  id: number; lead_no: string; full_name: string; phone: string | null; email: string | null; city: string | null; stage: string; temperature: string | null;
  score: number; owner_id: string | null; next_follow_up_at: string | null; created_at: string;
  programme: { code: string } | null; source: { name: string } | null;
};
const PAGE = 50;
type SP = { q?: string; stage?: string; programme?: string; source?: string; owner?: string; p?: string };

// Every enquiry the person may see (row security: heads and unlimited roles all; others their scope and their own), current cycle.
export default async function Leads({ searchParams }: { searchParams: Promise<SP> }) {
  const ctx = await requireOffice();
  const sp = await searchParams;
  const page = Math.max(0, Number(sp.p ?? 0) || 0);
  const db = loose(ctx.db);
  const [programmes, sources, people, { data: cyc }] = await Promise.all([
    programmesOf(ctx), sourcesOf(ctx), peopleOf(ctx),
    db.from("cycle").select("id, name").eq("org_id", ctx.org.id).eq("is_current", true).maybeSingle(),
  ]);
  const cycle = cyc as { id: number; name: string } | null;
  const names = new Map(people.map((p) => [p.user_id, p.name]));

  let q = db.from("lead")
    .select("id, lead_no, full_name, phone, email, city, stage, temperature, score, owner_id, next_follow_up_at, created_at, programme:programme!lead_programme_id_fkey(code), source:source!lead_source_id_fkey(name)")
    .eq("org_id", ctx.org.id).is("merged_into", null);
  if (cycle) q = q.eq("cycle_id", cycle.id);
  const term = (sp.q ?? "").replace(/[%,()*\\]/g, " ").trim().slice(0, 60);
  if (term) {
    const digits = term.replace(/\D/g, "");
    q = q.or([`full_name.ilike.%${term}%`, `lead_no.ilike.%${term}%`, `email.ilike.%${term}%`, ...(digits.length >= 4 ? [`phone.like.%${digits.slice(-10)}%`] : [])].join(","));
  }
  if (sp.stage && STAGE_NAME[sp.stage]) q = q.eq("stage", sp.stage);
  if (sp.programme && /^\d+$/.test(sp.programme)) q = q.eq("programme_id", Number(sp.programme));
  if (sp.source && /^\d+$/.test(sp.source)) q = q.eq("source_id", Number(sp.source));
  if (sp.owner === "me") q = q.eq("owner_id", ctx.userId);
  else if (sp.owner === "none") q = q.is("owner_id", null);
  else if (sp.owner && /^[0-9a-f-]{36}$/i.test(sp.owner)) q = q.eq("owner_id", sp.owner);
  const { data } = await q.order("created_at", { ascending: false }).order("id", { ascending: false }).range(page * PAGE, page * PAGE + PAGE);
  const rows = (data ?? []) as Row[];
  const list = rows.slice(0, PAGE);
  if (term) await logAccess(ctx, "search", "lead:", term);

  const qs = (n: number) => {
    const u = new URLSearchParams();
    for (const k of ["q", "stage", "programme", "source", "owner"] as const) if (sp[k]) u.set(k, sp[k]!);
    if (n) u.set("p", String(n));
    const s = u.toString();
    return "/leads" + (s ? "?" + s : "");
  };
  const counsellors = people.filter((p) => p.roles.includes("counsellor") || p.roles.includes("head"));

  const table = list.length ? (
    <Table head={[...(ctx.isHead ? [{ label: <span className="sr-only">Pick</span> }] : []), { label: "Enquiry" }, { label: "Programme" }, { label: "Stage" }, { label: "Counsellor" }, { label: "Next follow-up" }, { label: "Score", right: true }]}>
      {list.map((r) => (
        <tr key={r.id}>
          {ctx.isHead && <td className={`${td} w-8`}><input type="checkbox" name="lead" value={r.id} aria-label={`Pick ${r.lead_no}`} className="h-4 w-4 accent-cx-text" /></td>}
          <td className={td}>
            <Link href={`/leads/${r.id}`} className={linkCls}>{r.full_name}</Link>
            <span className="block text-[12.5px] text-cx-muted">{r.lead_no} · {phoneText(r.phone) || r.email}{r.city ? ` · ${r.city}` : ""}</span>
          </td>
          <td className={td}>{r.programme?.code ?? <span className="text-cx-faint">Not decided</span>}<span className="block text-[12.5px] text-cx-muted">{r.source?.name ?? ""}</span></td>
          <td className={td}>{STAGE_NAME[r.stage] ?? r.stage}{r.temperature && <span className="block text-[12.5px] capitalize text-cx-muted">{r.temperature}</span>}</td>
          <td className={td}>{r.owner_id ? names.get(r.owner_id) ?? "Former staff" : <span className="text-cx-faint">Unassigned</span>}</td>
          <td className={`${td} whitespace-nowrap`}>{r.next_follow_up_at ? <span className={isPast(r.next_follow_up_at) ? "text-cx-bad" : ""}>{when(r.next_follow_up_at)}</span> : ""}</td>
          <td className={`${td} text-right tabular-nums`}>{r.score}</td>
        </tr>
      ))}
    </Table>
  ) : <Empty>{term || sp.stage || sp.programme || sp.source || sp.owner ? "No enquiry matches." : "No enquiries yet. Add one, share the enquiry form, or import a list."}</Empty>;

  return (
    <div>
      <PageHeader title="All enquiries" sub={cycle ? `Admission cycle ${cycle.name}` : "Set the current admission cycle in Settings"}>
        <a href={`/leads/export${qs(0).slice("/leads".length)}`} className={btnGhost}>Export</a>
        {ctx.isCounsellor && <Link href="/leads/new" className={btnPrimary}>New enquiry</Link>}
      </PageHeader>
      <form className="mb-4 flex flex-wrap items-end gap-2" action="/leads">
        <div><label htmlFor="q" className="mb-1 block text-[12px] text-cx-muted">Search</label>
          <input id="q" name="q" defaultValue={sp.q ?? ""} maxLength={60} placeholder="Name, mobile, number" className={`${inputBase} w-52`} /></div>
        <div><label htmlFor="stage" className="mb-1 block text-[12px] text-cx-muted">Stage</label>
          <select id="stage" name="stage" defaultValue={sp.stage ?? ""} className={inputBase}><option value="">All</option>{STAGES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></div>
        <div><label htmlFor="programme" className="mb-1 block text-[12px] text-cx-muted">Programme</label>
          <select id="programme" name="programme" defaultValue={sp.programme ?? ""} className={inputBase}><option value="">All</option>{programmes.map((p) => <option key={p.id} value={p.id}>{p.code}</option>)}</select></div>
        <div><label htmlFor="source" className="mb-1 block text-[12px] text-cx-muted">Source</label>
          <select id="source" name="source" defaultValue={sp.source ?? ""} className={inputBase}><option value="">All</option>{sources.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></div>
        <div><label htmlFor="owner" className="mb-1 block text-[12px] text-cx-muted">Counsellor</label>
          <select id="owner" name="owner" defaultValue={sp.owner ?? ""} className={inputBase}>
            <option value="">Anyone</option><option value="me">Mine</option><option value="none">Unassigned</option>
            {counsellors.map((c) => <option key={c.user_id} value={c.user_id}>{c.name}</option>)}
          </select></div>
        <button className={btnGhost}>Show</button>
      </form>
      {ctx.isHead && list.length > 0 ? (
        <ActionForm action={assignLeads} className="space-y-3">
          <Section flush>{table}</Section>
          <div className="flex flex-wrap items-center gap-2">
            <label htmlFor="assign-to" className="text-[13px] text-cx-text-2">Assign the ticked enquiries to</label>
            <select id="assign-to" name="owner_id" className={inputBase} defaultValue="">
              <option value="">Nobody (unassign)</option>
              {counsellors.map((c) => <option key={c.user_id} value={c.user_id}>{c.name}</option>)}
            </select>
            <Submit className={btnGhost} pending="Assigning">Assign</Submit>
          </div>
        </ActionForm>
      ) : <Section flush>{table}</Section>}
      <div className="mt-3 flex gap-2">
        {page > 0 && <Link href={qs(page - 1)} className={btnGhost}>Newer</Link>}
        {rows.length > PAGE && <Link href={qs(page + 1)} className={btnGhost}>Older</Link>}
      </div>
    </div>
  );
}
