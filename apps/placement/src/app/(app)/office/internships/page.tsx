import Link from "next/link";
import { redirect } from "next/navigation";
import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { fmtDate } from "@/lib/format";
import { INTERN_STATUS, lpa } from "@/lib/offer";
import { PageHeader, Section, Empty, Table, td, Status, inputCls, inputBase, labelCls, btnPrimary, btnGhost, linkCls } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { saveInternship } from "../offers/actions";

export const metadata = { title: "Internships" };
export const dynamic = "force-dynamic";

type Row = { id: number; title: string; stipend: number | null; start_on: string | null; end_on: string | null; status: string; ppo_offer_id: number | null; feedback: unknown;
  student: { full_name: string; roll_number: string; programme: string | null } | null; company: { name: string } | null };
const PAGE = 50;

// Internships: created automatically when a student accepts an internship offer, or added here (e.g. found off-campus).
export default async function Internships({ searchParams }: { searchParams: Promise<{ status?: string; page?: string; new?: string }> }) {
  const sp = await searchParams;
  const ctx = await getCtx();
  if (!ctx.isStaff && !ctx.isFaculty) redirect("/home");
  const { db, org, isStaff, readOnly } = ctx;
  const l = loose(db);
  const page = Math.max(0, Number(sp.page) || 0);
  const status = sp.status && INTERN_STATUS[sp.status] ? sp.status : null;
  let q = l.from("internship").select("id, title, stipend, start_on, end_on, status, ppo_offer_id, feedback, student:student(full_name, roll_number, programme), company:company(name)", { count: "exact" })
    .eq("org_id", org.id).order("start_on", { ascending: false, nullsFirst: false }).order("id", { ascending: false }).range(page * PAGE, page * PAGE + PAGE - 1);
  if (status) q = q.eq("status", status);
  const [{ data, count }, { data: cos }] = await Promise.all([q, sp.new ? l.from("company").select("id, name").eq("org_id", org.id).neq("status", "blacklisted").order("name").limit(1000) : Promise.resolve({ data: [] })]);
  const rows = (data ?? []) as Row[];
  const companies = (cos ?? []) as { id: number; name: string }[];
  const total = count ?? 0;

  return (
    <div className="max-w-[1100px] space-y-4">
      <PageHeader title="Internships" sub="Ongoing and finished internships, company feedback, completion letters and pre-placement offers.">
        {isStaff && !readOnly && !sp.new && <Link className={btnPrimary} href="/office/internships?new=1">Add an internship</Link>}
      </PageHeader>
      {sp.new && isStaff && !readOnly && (
        <Section title="Add an internship" desc="For one that did not come through an internship offer here.">
          <ActionForm action={saveInternship} className="grid gap-3 md:grid-cols-4">
            <div><label className={labelCls} htmlFor="ir">Student roll number</label><input id="ir" name="roll" required maxLength={40} className={inputCls} /></div>
            <div><label className={labelCls} htmlFor="ic">Company</label><select id="ic" name="company" required className={inputCls}><option value="">Choose</option>{companies.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></div>
            <div className="md:col-span-2"><label className={labelCls} htmlFor="it">Role / title</label><input id="it" name="title" required maxLength={150} className={inputCls} /></div>
            <div><label className={labelCls} htmlFor="is">Stipend per month (Rs)</label><input id="is" name="stipend" inputMode="numeric" className={inputCls} /></div>
            <div><label className={labelCls} htmlFor="isd">Starts</label><input id="isd" name="start" type="date" className={inputCls} /></div>
            <div><label className={labelCls} htmlFor="ied">Ends</label><input id="ied" name="end" type="date" className={inputCls} /></div>
            <div><label className={labelCls} htmlFor="im">Mentor at the company</label><input id="im" name="mentor" maxLength={150} className={inputCls} /></div>
            <div className="flex gap-2"><Submit className={btnPrimary}>Add</Submit><Link className={btnGhost} href="/office/internships">Cancel</Link></div>
          </ActionForm>
        </Section>
      )}
      <form className="flex items-end gap-2">
        <div><label className={labelCls} htmlFor="fs">State</label><select id="fs" name="status" defaultValue={status ?? ""} className={inputBase}><option value="">All</option>{Object.entries(INTERN_STATUS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}</select></div>
        <button className={btnGhost}>Show</button>
      </form>
      <Section flush>
        {rows.length ? (
          <Table head={[{ label: "Student" }, { label: "Company and role" }, { label: "Stipend", right: true }, { label: "Dates" }, { label: "State" }, { label: "Feedback and PPO" }]}>
            {rows.map((r) => (
              <tr key={r.id}>
                <td className={td}><Link className={linkCls} href={`/office/internships/${r.id}`}>{r.student?.full_name}</Link> <span className="text-cx-faint">{r.student?.roll_number}</span></td>
                <td className={td}>{r.company?.name}<div className="text-[12px] text-cx-muted">{r.title}</div></td>
                <td className={`${td} text-right tabular-nums`}>{r.stipend != null ? `${lpa(r.stipend)}/month` : "-"}</td>
                <td className={td}>{fmtDate(r.start_on) || "-"} to {fmtDate(r.end_on) || "-"}</td>
                <td className={td}><Status tone={INTERN_STATUS[r.status]?.tone ?? "off"}>{INTERN_STATUS[r.status]?.label ?? r.status}</Status></td>
                <td className={td}><span className="text-[12.5px] text-cx-muted">{[r.feedback ? "feedback in" : null, r.ppo_offer_id ? "PPO made" : null].filter(Boolean).join(" · ")}</span></td>
              </tr>
            ))}
          </Table>
        ) : <Empty>No internships yet.</Empty>}
        {total > PAGE && (
          <div className="flex items-center justify-between border-t border-cx-line px-5 py-3 text-[13px] text-cx-muted">
            <span>{page * PAGE + 1} to {Math.min(total, (page + 1) * PAGE)} of {total}</span>
            <span className="flex gap-2">{page > 0 && <Link className={btnGhost} href={`/office/internships?page=${page - 1}${status ? `&status=${status}` : ""}`}>Previous</Link>}{(page + 1) * PAGE < total && <Link className={btnGhost} href={`/office/internships?page=${page + 1}${status ? `&status=${status}` : ""}`}>Next</Link>}</span>
          </div>
        )}
      </Section>
    </div>
  );
}
