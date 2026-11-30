import Link from "next/link";
import { requireOwnerOrHead } from "@/lib/context";
import { loose } from "@/lib/loose";
import { Section, Table, td, Empty, inputCls, labelCls, btnGhost, btnPrimary, linkCls } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { saveRetention } from "./actions";

export const metadata = { title: "Data protection" };

type Inv = {
  employees_current: number; employees_former: number; documents: number; letters: number; family: number; qualifications: number;
  service_events: number; payslips: number; leave_requests: number; applicants: number; applications: number; with_photo: number; retention_months: number;
};
type Ev = { id: number; at: string; actor_name: string | null; label: string | null; detail: { format?: string; by?: string } | null };

const when = (ts: string) => new Date(ts).toLocaleString("en-IN", { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit", hour12: true, timeZone: "Asia/Kolkata" });

// What this organisation keeps about people, how long, and the way to answer a person who asks for
// their own data. Owner and HR Head only.
export default async function DataProtection() {
  const ctx = await requireOwnerOrHead();
  const db = loose(ctx.db);
  const [{ data: inv }, { data: events }] = await Promise.all([
    db.rpc("data_inventory", { p_org: ctx.org.id }),
    db.from("access_event").select("id, at, actor_name, label, detail").eq("org_id", ctx.org.id).eq("kind", "export").eq("entity", "employee_data").order("id", { ascending: false }).limit(10),
  ]);
  const i = (inv ?? {}) as Partial<Inv>;
  const n = (v: number | undefined) => (v ?? 0).toLocaleString("en-IN");
  const rows: [string, string, string, string][] = [
    ["Employee records", "Name, job, contact, birth date, photo, personal and emergency details, family, qualifications, past jobs, service book", "Row security: HR sees all, a manager sees the team's basics, a person sees their own. Every change is in the access log.", `${n(i.employees_current)} current, ${n(i.employees_former)} former`],
    ["Statutory numbers", "PAN, bank account, Aadhaar, UAN and ESI numbers", "Stored encrypted. Shown masked; each reveal is logged.", "With each record"],
    ["Documents and photos", "Files uploaded for a person (certificates, proofs, photo)", "Private storage with no public address. Opened through a short-lived link, and each opening is logged.", `${n(i.documents)} documents, ${n(i.with_photo)} photos`],
    ["Letters", "Appointment, confirmation, relieving and other letters issued", "Kept with the employee record.", `${n(i.letters)}`],
    ["Attendance and leave", "Daily attendance, punches, leave requests and balances", "Seen by the person, their approvers and HR.", `${n(i.leave_requests)} leave requests`],
    ["Pay", "Salary, payslips, loans, claims, tax declarations", "Only the payroll, HR Head and Accounts roles and the person themselves. Every look at salary is logged.", `${n(i.payslips)} payslips`],
    ["Candidates", "Applicants, applications, resumes, interview notes, offers", "Resumes are in private storage. Kept for the months set below, then deleted every night.", `${n(i.applicants)} candidates, ${n(i.applications)} applications`],
    ["Access log", "Who changed, viewed or exported what, and when", "Cannot be edited or deleted by anyone in the organisation.", "Whole account"],
  ];

  return (
    <div className="max-w-[1000px] space-y-4">
      <Section title="What is stored" desc="A plain list of the personal data this organisation keeps in Eternity HR." flush>
        <Table head={[{ label: "Data" }, { label: "What it holds" }, { label: "How it is protected" }, { label: "Amount" }]}>
          {rows.map(([a, b, c, d]) => (
            <tr key={a}><td className={`${td} font-medium text-cx-text`}>{a}</td><td className={td}>{b}</td><td className={td}>{c}</td><td className={`${td} whitespace-nowrap`}>{d}</td></tr>
          ))}
        </Table>
      </Section>

      <Section title="How long it is kept" desc="One place for the retention settings.">
        <ActionForm action={saveRetention} className="flex flex-wrap items-end gap-3">
          <div className="w-64"><label htmlFor="dp-months" className={labelCls}>Keep unsuccessful candidates for (months)</label>
            <input id="dp-months" name="months" type="number" min={1} max={120} required defaultValue={i.retention_months ?? 12} className={inputCls} /></div>
          <Submit className={btnPrimary}>Save</Submit>
          <Link href="/recruitment/settings" className={btnGhost}>Candidate consent wording and clean-up</Link>
        </ActionForm>
        <ul className="mt-4 list-disc space-y-1 pl-5 text-[13.5px] text-cx-text-2">
          <li>Rejected and withdrawn candidates, and candidates for posts closed longer than this, are deleted every night with their resumes. A hired candidate stays as the employee.</li>
          <li>A candidate can be erased at once on request, from their page.</li>
          <li>Employee, payroll and statutory records are kept for as long as the account is open, because pay and statutory records must be kept for years. Nothing is deleted when someone leaves; a former employee keeps their payslips.</li>
          <li>The access log is kept for the life of the account.</li>
        </ul>
      </Section>

      <Section title="A person asks for their own data" desc="Download everything held about one employee, to give them on request. Pay is included only if you may see pay. Every download is written to the access log. Employees can also download their own from My profile.">
        <form action="/api/data-export" method="get" className="flex flex-wrap items-end gap-3">
          <div className="w-56"><label htmlFor="dx-code" className={labelCls}>Employee number</label><input id="dx-code" name="code" required maxLength={30} className={inputCls} /></div>
          <div className="w-40"><label htmlFor="dx-fmt" className={labelCls}>Format</label>
            <select id="dx-fmt" name="format" className={inputCls} defaultValue="json"><option value="json">JSON</option><option value="csv">CSV (spreadsheet)</option></select></div>
          <button className={btnPrimary}>Download</button>
        </form>
        <h3 className="mb-2 mt-5 text-[13px] font-medium text-cx-text">Recent downloads</h3>
        {(events ?? []).length ? (
          <ul className="divide-y divide-cx-line text-[13.5px]">
            {(events as Ev[]).map((e) => (
              <li key={e.id} className="flex flex-wrap justify-between gap-2 py-1.5"><span className="text-cx-text">{e.label} <span className="text-cx-muted">by {e.detail?.by === "the person" ? "the person themselves" : e.actor_name ?? "HR"}, {e.detail?.format?.toUpperCase()}</span></span><span className="text-cx-muted">{when(e.at)}</span></li>
            ))}
          </ul>
        ) : <Empty>No downloads yet.</Empty>}
        <p className="mt-3 text-[12.5px] text-cx-muted">The full trail is in the <Link href="/settings/access-log?kind=export" className={linkCls}>access log</Link>.</p>
      </Section>
    </div>
  );
}
