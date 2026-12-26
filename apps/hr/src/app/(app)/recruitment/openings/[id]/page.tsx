import Link from "next/link";
import { notFound } from "next/navigation";
import { requireEditor } from "@/lib/editor";
import { loose } from "@/lib/loose";
import { fmtDate } from "@/lib/format";
import { OPENING_STATUS, SOURCES, STAGE_LABEL, STAGE_TONE } from "@/lib/recruit";
import { loadLookups } from "@/lib/lookups";
import { PageHeader, Section, Empty, Status, Table, td, inputCls, labelCls, btnPrimary, btnGhost } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { setOpeningStatus, addCandidate } from "../../actions";
import { OpeningForm, type OpeningRow } from "../opening-form";

export const metadata = { title: "Open post" };

export default async function OpeningPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^\d+$/.test(id)) notFound();
  const ctx = await requireEditor();
  const db = loose(ctx.db);
  const { data: o } = await db.from("opening").select("*").eq("org_id", ctx.org.id).eq("id", Number(id)).maybeSingle();
  if (!o) notFound();
  const [{ data: apps }, lk, { data: reqs }] = await Promise.all([
    db.from("application").select("id, stage, created_at, applicant_id").eq("opening_id", o.id).order("created_at", { ascending: false }).limit(300),
    loadLookups(db, ctx.org.id),
    db.from("requisition").select("id, title, positions").eq("org_id", ctx.org.id).eq("status", "approved").limit(100),
  ]);
  const ids = [...new Set(((apps ?? []) as { applicant_id: number }[]).map((a) => a.applicant_id))];
  const { data: people } = ids.length ? await db.from("applicant").select("id, full_name, email").in("id", ids) : { data: [] };
  const who = new Map<number, { full_name: string; email: string }>((people ?? []).map((p: { id: number; full_name: string; email: string }) => [p.id, p]));
  const sub = (await db.from("settings").select("sub_address").eq("org_id", ctx.org.id).maybeSingle()).data?.sub_address as string | null | undefined;

  return (
    <div>
      <PageHeader show title={o.title} sub={<><Status tone={o.status === "open" ? "ok" : o.status === "draft" ? "warn" : "off"}>{OPENING_STATUS[o.status]}</Status></>}>
        <Link href={`/recruitment/openings/${o.id}/form`} className={btnGhost}>Application form</Link>
        {o.status !== "open" && <ActionForm action={setOpeningStatus}><input type="hidden" name="id" value={o.id} /><input type="hidden" name="status" value="open" /><Submit className={btnPrimary} pending="Opening">Open the post</Submit></ActionForm>}
        {o.status === "open" && <ActionForm action={setOpeningStatus}><input type="hidden" name="id" value={o.id} /><input type="hidden" name="status" value="closed" /><Submit className={btnGhost} pending="Closing">Close the post</Submit></ActionForm>}
      </PageHeader>
      {o.status === "open" && o.is_public && sub && (
        <p className="mb-4 text-[13px] text-cx-muted">Public link: <Link href={`/careers/${sub}/${o.id}`} className="text-cx-link hover:underline" target="_blank">/careers/{sub}/{o.id}</Link></p>
      )}
      <div className="grid items-start gap-4 lg:grid-cols-[1fr_380px]">
        <div className="space-y-4">
          <Section title="Candidates" flush>
            {(apps ?? []).length ? (
              <Table head={[{ label: "Candidate" }, { label: "Applied" }, { label: "Stage" }]}>
                {(apps as { id: number; stage: string; created_at: string; applicant_id: number }[]).map((a) => (
                  <tr key={a.id} className="border-t border-cx-line">
                    <td className={td}><Link href={`/recruitment/applications/${a.id}`} className="font-medium text-cx-text hover:underline">{who.get(a.applicant_id)?.full_name ?? "Candidate"}</Link>
                      <p className="text-[12.5px] text-cx-muted">{who.get(a.applicant_id)?.email}</p></td>
                    <td className={td}>{fmtDate(a.created_at.slice(0, 10))}</td>
                    <td className={td}><Status tone={STAGE_TONE[a.stage] ?? "off"}>{STAGE_LABEL[a.stage]}</Status></td>
                  </tr>
                ))}
              </Table>
            ) : <Empty>No candidates yet.</Empty>}
          </Section>
          <Section title="Add a candidate" desc="For someone who applied on paper, by referral or in person. Only add people who agreed to HR keeping their details.">
            <ActionForm action={addCandidate} reset className="space-y-3">
              <input type="hidden" name="opening_id" value={o.id} />
              <div className="grid gap-3 sm:grid-cols-2">
                <div><label htmlFor="ac-n" className={labelCls}>Name</label><input id="ac-n" name="name" required maxLength={150} className={inputCls} /></div>
                <div><label htmlFor="ac-e" className={labelCls}>Email</label><input id="ac-e" name="email" type="email" required maxLength={200} className={inputCls} /></div>
                <div><label htmlFor="ac-p" className={labelCls}>Phone</label><input id="ac-p" name="phone" maxLength={20} className={inputCls} /></div>
                <div><label htmlFor="ac-s" className={labelCls}>Source</label>
                  <select required id="ac-s" name="source" className={inputCls}>{SOURCES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></div>
                <div><label htmlFor="ac-x" className={labelCls}>Years of experience</label><input id="ac-x" name="experience" type="number" min={0} max={60} step="0.5" className={inputCls} /></div>
                <div><label htmlFor="ac-q" className={labelCls}>Qualification</label><input id="ac-q" name="qualification" maxLength={200} className={inputCls} /></div>
              </div>
              <div><label htmlFor="ac-em" className={labelCls}>Present employer</label><input id="ac-em" name="employer" maxLength={150} className={inputCls} /></div>
              <label className="flex items-center gap-2 text-[13.5px] text-cx-text"><input type="checkbox" name="consent" className="h-4 w-4 rounded border-cx-line-strong" /> The candidate agreed to HR keeping these details for hiring</label>
              <Submit className={btnGhost} pending="Adding">Add candidate</Submit>
            </ActionForm>
          </Section>
        </div>
        <Section title="Details">
          <OpeningForm lk={lk} reqs={(reqs ?? []) as { id: number; title: string; positions: number }[]} o={o as OpeningRow} />
        </Section>
      </div>
    </div>
  );
}
