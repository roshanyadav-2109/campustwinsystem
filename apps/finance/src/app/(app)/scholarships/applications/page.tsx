import { Who } from "@/components/who";
import Link from "next/link";
import { scholarCtx, loadDesk, APP_STATUS, type Application } from "@/lib/scholarships";
import { amt, fmtDate } from "@/lib/format";
import { PageHeader, Section, Table, td, tdHide, Empty, inputCls, labelCls, btnPrimary, btnGhost, btnQuiet, Status } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { decideApplication, enterApplication, withdrawApplication } from "../actions";

export const metadata = { title: "Scholarship applications" };
const tone = (s: string) => (s === "approved" ? "ok" : s === "rejected" ? "bad" : s === "withdrawn" ? "off" : "warn") as "ok" | "bad" | "off" | "warn";
const FILTERS: [string, string][] = [["waiting", "Waiting"], ["approved", "Approved"], ["rejected", "Not selected"], ["all", "All"]];

function Decide({ a }: { a: Application }) {
  const suggest = a.schemeAmountKind === "percent" ? undefined : a.schemeAmount;
  return (
    <div className="flex flex-col gap-2">
      <ActionForm action={decideApplication} className="flex flex-wrap items-center gap-2">
        <input type="hidden" name="id" value={a.id} /><input type="hidden" name="status" value="approved" />
        <input name="amount" inputMode="decimal" defaultValue={suggest} aria-label={`Amount awarded to ${a.name}`} required placeholder="Amount" className={`${inputCls} w-28`} />
        <label className="flex items-center gap-1 text-[12.5px] text-cx-text-2"><input type="checkbox" name="docs_ok" defaultChecked={a.docsVerified} /> Documents seen</label>
        <Submit className={btnPrimary} pending="Saving">Approve</Submit>
      </ActionForm>
      <ActionForm action={decideApplication} className="flex flex-wrap items-center gap-2">
        <input type="hidden" name="id" value={a.id} /><input type="hidden" name="status" value="rejected" />
        <input name="reason" aria-label={`Why ${a.name} is not selected`} required minLength={3} placeholder="Reason" className={`${inputCls} w-52`} />
        <Submit className={btnGhost} pending="Saving">Not selected</Submit>
      </ActionForm>
      {a.status === "submitted" && (
        <ActionForm action={decideApplication}><input type="hidden" name="id" value={a.id} /><input type="hidden" name="status" value="shortlisted" /><Submit className={btnQuiet} pending="Saving">Shortlist</Submit></ActionForm>
      )}
    </div>
  );
}

export default async function Applications({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const ctx = await scholarCtx("all");
  const [desk, sp] = await Promise.all([loadDesk(ctx), searchParams]);
  const f = FILTERS.some(([k]) => k === sp.show) ? sp.show! : desk.applications.some((a) => a.status === "submitted" || a.status === "shortlisted") ? "waiting" : "all";
  const rows = desk.applications.filter((a) => (f === "all" ? true : f === "waiting" ? a.status === "submitted" || a.status === "shortlisted" : a.status === f));
  const open = desk.schemes.filter((s) => s.status === "open");
  return (
    <div>
      <PageHeader title="Applications" sub="Students apply in CampusTwin when your books are linked to it; you can also enter one for a student" />
      <nav className="mb-3 flex gap-2 text-[13px]">{FILTERS.map(([k, label]) => <Link key={k} href={`/scholarships/applications?show=${k}`} className={k === f ? "font-medium text-cx-text" : "text-cx-muted hover:text-cx-text"}>{label}</Link>)}</nav>
      <Section flush>
        {rows.length ? (
          <Table head={[{ label: "Student" }, { label: "Admission no", hide: true }, { label: "Scholarship" }, { label: "Applied" }, { label: "Documents" }, { label: "Status" }, { label: "Awarded", right: true }, { label: "" }]}>
            {rows.map((a) => (
              <tr key={a.id} className="align-top">
                <td className={td}><Who id={a.payerId ?? a.admissionNo} name={a.name} small={[a.classKey, a.byFamily ? "Applied in CampusTwin" : "Entered by the office"].filter(Boolean).join(", ")} />
                  {a.statement && <span className="mt-1 block max-w-xs text-[12.5px]">{a.statement}</span>}</td><td className={tdHide}>{a.admissionNo}</td>
                <td className={td}>{a.schemeName}<span className="block text-[12px] text-cx-faint">{a.schemeAmountKind === "percent" ? `${a.schemeAmount}% of the fee` : amt(a.schemeAmount)}</span></td>
                <td className={td}>{fmtDate(a.createdAt.slice(0, 10))}</td>
                <td className={td}>{a.docsRequired.length ? a.docsRequired.join(", ") : "None asked"}{a.docsNote && <span className="block text-[12px] text-cx-faint">{a.docsNote}</span>}<span className="block text-[12px]">{a.docsVerified ? "Seen" : "Not yet seen"}</span></td>
                <td className={td}><Status tone={tone(a.status)}>{APP_STATUS[a.status]}</Status>{a.reason && <span className="block max-w-[14rem] text-[12px] text-cx-faint">{a.reason}</span>}</td>
                <td className={`${td} text-right tabular-nums`}>{a.awarded != null ? amt(a.awarded) : ""}</td>
                <td className={td}>
                  {(a.status === "submitted" || a.status === "shortlisted") && (
                    <div className="flex flex-col gap-2">
                      {ctx.caps.approve && <Decide a={a} />}
                      {ctx.caps.setup && <ActionForm action={withdrawApplication}><input type="hidden" name="id" value={a.id} /><Submit className={btnQuiet} pending="Saving">Withdraw</Submit></ActionForm>}
                    </div>
                  )}
                </td>
              </tr>
            ))}
          </Table>
        ) : <Empty>No applications here.</Empty>}
      </Section>
      {ctx.caps.setup && (
        <div className="mt-4">
          <Section title="Enter an application" desc="For a student who applied on paper. Only open schemes are listed.">
            {open.length ? (
              <ActionForm action={enterApplication} reset className="grid gap-3 sm:grid-cols-2">
                <div><label className={labelCls} htmlFor="ea-s">Scholarship</label><select id="ea-s" name="scheme_id" className={inputCls} required><option value="">Choose</option>{open.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></div>
                <div><label className={labelCls} htmlFor="ea-w">Student&apos;s admission number</label><input id="ea-w" name="who" className={inputCls} required /></div>
                <div><label className={labelCls} htmlFor="ea-st">Statement (optional)</label><input id="ea-st" name="statement" maxLength={1000} className={inputCls} /></div>
                <div><label className={labelCls} htmlFor="ea-d">Documents brought (optional)</label><input id="ea-d" name="docs_note" maxLength={500} className={inputCls} /></div>
                <div><Submit className={btnPrimary} pending="Saving">Enter application</Submit></div>
              </ActionForm>
            ) : <Empty>Open a scheme first.</Empty>}
          </Section>
        </div>
      )}
    </div>
  );
}
