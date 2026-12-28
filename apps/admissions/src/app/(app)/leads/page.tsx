import { PickField, type Option } from "@/components/picker";
import { peopleOptions, sourceOptions } from "@/lib/options";
import { sessionOf } from "@/lib/session";
import { YearPicker } from "@/components/year-picker";
import Link from "next/link";
import { requireOffice } from "@/lib/context";
import { loose } from "@/lib/loose";
import { programmesOf, sourcesOf, peopleOf } from "@/lib/data";
import { STAGES, STAGE_NAME, phoneText, when, isPast } from "@/lib/leads";
import { logAccess } from "@/lib/access";
import { PageHeader, Section, Table, td, tdHide, Empty, inputBase, btnGhost, btnPrimary } from "@/components/ui";
import { Interest, Staff, Student } from "@/components/people";
import { SourceMark, StageChip, STAGE_TONE } from "@/components/dash/marks";
import { FilterBox, Filters, SearchBox } from "@/components/dash/filter-box";
import { onPhone } from "@/phone/on-phone";
import { PhoneLeads } from "@/phone/leads/leads";
import { ActionForm, Submit } from "@/components/action-form";
import { assignLeads } from "./actions";

export const metadata = { title: "All enquiries" };
export const dynamic = "force-dynamic";

type Row = {
  id: number; lead_no: string; full_name: string; phone: string | null; email: string | null; city: string | null; stage: string; temperature: string | null;
  score: number; owner_id: string | null; next_follow_up_at: string | null; created_at: string;
  programme: { name: string } | null; source: { name: string; kind: string } | null;
};
const PAGE = 50;
type SP = { q?: string; stage?: string; programme?: string; source?: string; owner?: string; p?: string };

// Every enquiry the person may see (row security: heads and unlimited roles all; others their scope and their own), current cycle.
export default async function Leads({ searchParams }: { searchParams: Promise<SP> }) {
  const ctx = await requireOffice();
  const sp = await searchParams;
  const page = Math.max(0, Number(sp.p ?? 0) || 0);
  const db = loose(ctx.db);
  const [programmes, sources, people, cycle] = await Promise.all([
    programmesOf(ctx), sourcesOf(ctx), peopleOf(ctx),
    sessionOf(ctx),
  ]);
  const names = new Map(people.map((p) => [p.user_id, p.name]));

  let q = db.from("lead")
    .select("id, lead_no, full_name, phone, email, city, stage, temperature, score, owner_id, next_follow_up_at, created_at, programme:programme!lead_programme_id_fkey(name), source:source!lead_source_id_fkey(name, kind)")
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

  const any = !!(term || sp.stage || sp.programme || sp.source || sp.owner);
  const table = list.length ? (
    <Table head={[...(ctx.isHead ? [{ label: <span className="sr-only">Pick</span>, width: "36px" }] : []), { label: "Name" }, { label: "Source", hide: true }, { label: "Programme", hide: true }, { label: "Stage" }, { label: "Interest", hide: true }, { label: "Counsellor", hide: true }, { label: "Next follow-up", hide: true }, { label: "Score", right: true, hide: true }]}>
      {list.map((r) => (
        <tr key={r.id}>
          {ctx.isHead && <td className={td}><input type="checkbox" name="lead" value={r.id} aria-label={`Pick ${r.full_name}`} className="block h-4 w-4 accent-[#2b4fd8]" /></td>}
          <td className={td}><Student href={`/leads/${r.id}`} name={r.full_name} small={phoneText(r.phone) || r.email} /></td>
          <td className={tdHide}>{r.source && <span className="flex items-center gap-2.5"><SourceMark kind={r.source.kind} name={r.source.name} />{r.source.name}</span>}</td>
          <td className={tdHide}>{r.programme?.name ?? <span className="text-cx-faint">Not decided</span>}</td>
          <td className={td}><StageChip stage={r.stage}>{STAGE_NAME[r.stage] ?? r.stage}</StageChip></td>
          <td className={tdHide}><Interest value={r.temperature} /></td>
          <td className={tdHide}><Staff name={r.owner_id ? names.get(r.owner_id) ?? "Former staff" : null} /></td>
          <td className={`${tdHide} whitespace-nowrap`}>{r.next_follow_up_at ? <span className={isPast(r.next_follow_up_at) ? "text-cx-bad" : ""}>{when(r.next_follow_up_at)}</span> : <span className="text-cx-faint">None</span>}</td>
          <td className={`${tdHide} text-right font-semibold tabular-nums`}>{r.score}</td>
        </tr>
      ))}
    </Table>
  ) : <Empty>{any ? "No enquiry matches" : "No enquiries yet"}</Empty>;

  const phone = await onPhone();
  return (
    <div>
      <PageHeader title="Enquiries"><YearPicker />
        {!phone && <a href={`/leads/export${qs(0).slice("/leads".length)}`} className={btnGhost}>Export</a>}
        {ctx.isCounsellor && <Link href="/leads/new" className={btnPrimary}>Add enquiry</Link>}
      </PageHeader>
      <Filters>
        <SearchBox placeholder="Name, mobile or number" />
        <FilterBox name="stage" label="Stage" icon="pulse" value={sp.stage ?? ""} options={[["", "All stages"], ...STAGES.map(([k, n]): Option => [k, n, { tint: STAGE_TONE[k] }])]} />
        <FilterBox name="programme" label="Programme" icon="classes" value={sp.programme ?? ""} options={[["", "All programmes"], ...programmes.map((x): [string, string] => [String(x.id), x.name])]} />
        <FilterBox name="source" label="Source" icon="announcements" value={sp.source ?? ""} options={[["", "All sources"], ...sourceOptions(sources)]} />
        <FilterBox name="owner" label="Counsellor" icon="team" value={sp.owner ?? ""} options={[["", "All counsellors"], ["me", "Mine", { icon: "person-fill" }], ["none", "No counsellor", { icon: "x" }], ...peopleOptions(counsellors)]} />
      </Filters>
      {phone && list.length > 0 ? <PhoneLeads rows={list} /> : ctx.isHead && list.length > 0 ? (
        <ActionForm action={assignLeads}>
          <Section className="pt-4" flush>{table}
            <div className="flex flex-wrap items-center gap-2.5 px-5 pb-4 pt-3">
              <label htmlFor="assign-to" className="text-[13px] text-cx-text-2">Give the ticked ones to</label>
              <PickField id="assign-to" name="owner_id" className={inputBase} defaultValue="" options={[["", "Nobody", { icon: "team" }], ...peopleOptions(counsellors)]} />
              <Submit className={btnGhost} pending="Saving">Save</Submit>
            </div>
          </Section>
        </ActionForm>
      ) : <Section className="pt-4" flush>{table}</Section>}
      <div className="mt-3 flex justify-end gap-2">
        {page > 0 && <Link href={qs(page - 1)} className={btnGhost}>Newer</Link>}
        {rows.length > PAGE && <Link href={qs(page + 1)} className={btnGhost}>Older</Link>}
      </div>
    </div>
  );
}
