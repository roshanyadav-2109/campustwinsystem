import Link from "next/link";
import { requireOffice } from "@/lib/context";
import { loose } from "@/lib/loose";
import { phoneText, when } from "@/lib/leads";
import { PageHeader, Section, Table, td, tdHide, Empty, Chip, btnGhost, kpiStrip, Kpi } from "@/components/ui";
import { Student } from "@/components/people";
import { FilterBox, Filters, SearchBox } from "@/components/dash/filter-box";
import { AppChip, STATE_NAME } from "./state";
import { onPhone } from "@/phone/on-phone";
import { PhoneApplications } from "@/phone/applications/applications";

export const metadata = { title: "Applications" };
export const dynamic = "force-dynamic";

type Row = { id: number; app_no: string; full_name: string | null; phone: string | null; category: string | null; status: string; submitted_at: string | null;
  last_exam_pct: number | null; result_awaited: boolean; fee_status: string | null; docs_ok: boolean | null; p1: { code: string } | null; form: { name: string } | null };
const PAGE = 50;
const SHOW = ["submitted", "returned", "under_review", "verified", "rejected", "withdrawn"];

// Submitted applications (drafts stay with the applicant). Row security: heads and unlimited roles all, others by first choice.
export default async function Applications({ searchParams }: { searchParams: Promise<{ status?: string; q?: string; p?: string }> }) {
  const ctx = await requireOffice();
  const sp = await searchParams;
  const page = Math.max(0, Number(sp.p ?? 0) || 0);
  const db = loose(ctx.db);
  const { data: cyc } = await db.from("cycle").select("id, name").eq("org_id", ctx.org.id).eq("is_current", true).maybeSingle();
  const cycle = cyc as { id: number; name: string } | null;
  let q = db.from("application").select("id, app_no, full_name, phone, category, status, submitted_at, last_exam_pct, result_awaited, fee_status, docs_ok, p1:programme!application_programme1_id_fkey(code), form:form!application_form_id_fkey(name)")
    .eq("org_id", ctx.org.id).neq("status", "draft");
  if (cycle) q = q.eq("cycle_id", cycle.id);
  if (sp.status && SHOW.includes(sp.status)) q = q.eq("status", sp.status);
  const term = (sp.q ?? "").replace(/[%,()*\\]/g, " ").trim().slice(0, 60);
  if (term) q = q.or(`full_name.ilike.%${term}%,app_no.ilike.%${term}%`);
  const [{ data }, { data: counts }] = await Promise.all([
    q.order("submitted_at", { ascending: false, nullsFirst: false }).order("id", { ascending: false }).range(page * PAGE, page * PAGE + PAGE),
    db.from("application").select("status").eq("org_id", ctx.org.id).neq("status", "draft").eq("cycle_id", cycle?.id ?? -1),
  ]);
  const rows = (data ?? []) as Row[];
  const list = rows.slice(0, PAGE);
  const n = (s: string) => ((counts ?? []) as { status: string }[]).filter((r) => r.status === s).length;
  const qs = (k: number) => { const u = new URLSearchParams(); if (sp.status) u.set("status", sp.status); if (sp.q) u.set("q", sp.q); if (k) u.set("p", String(k)); const s = u.toString(); return "/applications" + (s ? "?" + s : ""); };
  const phone = await onPhone();
  const COUNTS = [["submitted", "To check", "#2784ee"], ["under_review", "Checking", "#6d3be8"], ["returned", "Sent back", "#d97706"], ["verified", "Checked", "#16a765"]];
  return (
    <div>
      <PageHeader title="Applications" sub={cycle?.name} />
      {!phone && (
        <div className={kpiStrip}>
          <Kpi label="To check" value={n("submitted")} />
          <Kpi label="Being checked" value={n("under_review")} ink="violet" />
          <Kpi label="Sent back" value={n("returned")} ink="amber" />
          <Kpi label="Checked" value={n("verified")} ink="green" />
        </div>
      )}
      <Filters>
        <SearchBox placeholder="Name or number" />
        <FilterBox name="status" label="Status" icon="pulse" value={sp.status ?? ""} options={[["", "All states"], ...SHOW.map((s): [string, string] => [s, STATE_NAME[s]])]} />
      </Filters>
      {phone ? (
        <>
          <PhoneApplications rows={list} counts={COUNTS.map(([k, label, colour]) => ({ label, colour, value: n(k), href: `/applications?status=${k}` }))} />
          {!list.length && <p className="py-10 text-center text-[13.5px] text-cx-text-2">{term || sp.status ? "No application matches" : "No applications yet"}</p>}
        </>
      ) : <Section className="pt-4" flush>
        {list.length ? (
          <Table head={[{ label: "Applicant" }, { label: "Programme", hide: true }, { label: "Category", hide: true }, { label: "Marks", hide: true }, { label: "Status" }, { label: "Fee", hide: true }, { label: "Documents", hide: true }, { label: "Sent", hide: true }]}>
            {list.map((r) => (
              <tr key={r.id}>
                <td className={td}><Student href={`/applications/${r.id}`} name={r.full_name ?? "Unnamed"} small={phoneText(r.phone) || r.app_no} /></td>
                <td className={tdHide}><span title={r.form?.name ?? undefined}>{r.p1?.code ?? ""}</span></td>
                <td className={`${tdHide} uppercase`}>{r.category ?? ""}</td>
                <td className={tdHide}>
                  {r.result_awaited ? <span className="text-cx-muted">Awaited</span> : r.last_exam_pct != null ? (
                    <span className="flex items-center gap-2.5 tabular-nums"><span aria-hidden="true" className="h-[8px] w-[64px] overflow-hidden rounded-full bg-[#dfe9f7]"><span className="block h-full rounded-full bg-cx-blue" style={{ width: `${r.last_exam_pct}%` }} /></span>{r.last_exam_pct}%</span>
                  ) : null}
                </td>
                <td className={td}><AppChip status={r.status} /></td>
                <td className={tdHide}>{r.fee_status === "paid" ? <Chip tone="ok">Paid</Chip> : r.fee_status === "waived" ? <Chip tone="off">Waived</Chip> : r.fee_status === "none" ? <span className="text-cx-faint">No fee</span> : <Chip tone="bad">Unpaid</Chip>}</td>
                <td className={tdHide}>{r.docs_ok ? <Chip tone="ok">Complete</Chip> : <Chip tone="warn">Not complete</Chip>}</td>
                <td className={`${tdHide} whitespace-nowrap`}>{when(r.submitted_at)}</td>
              </tr>
            ))}
          </Table>
        ) : <Empty action={term || sp.status || !ctx.isHead ? undefined : <Link href="/setup/forms" className={btnGhost}>Application forms</Link>}>{term || sp.status ? "No application matches" : "No applications yet"}</Empty>}
      </Section>}
      <div className="mt-3 flex justify-end gap-2">
        {page > 0 && <Link href={qs(page - 1)} className={btnGhost}>Newer</Link>}
        {rows.length > PAGE && <Link href={qs(page + 1)} className={btnGhost}>Older</Link>}
      </div>
    </div>
  );
}
