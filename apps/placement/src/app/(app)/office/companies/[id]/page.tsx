import Link from "next/link";
import { notFound } from "next/navigation";
import { requireOffice } from "@/lib/context";
import { loose } from "@/lib/loose";
import { fmtDate, inr } from "@/lib/format";
import { fileUrl } from "@/lib/files";
import { COMPANY_STATUS, COMPANY_TIER, DRIVE_STATUS, FILE_KIND, INTERACTION_KIND, JOB_KIND, JOB_STATUS, companyTone, ctcText, driveTone, jobTone } from "@/lib/drive";
import { PageHeader, Section, Empty, Status, Table, td, linkCls, inputCls, labelCls, btnGhost, btnPrimary, btnDanger, btnQuiet } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { CompanyForm, type CompanyRow } from "@/components/company-form";
import { CompanyFileUpload } from "@/components/company-file-upload";
import { addInteraction, blacklistCompany, deleteContact, removeCompanyFile, saveCompany, saveContact } from "../actions";

export const metadata = { title: "Company" };
export const dynamic = "force-dynamic";

type Contact = { id: number; name: string; role: string | null; email: string | null; phone: string | null; is_primary: boolean };
type Note = { id: number; kind: string; note: string; happened_on: string; next_follow_up: string | null; follow_up_done: boolean };
type FileRow = { id: number; kind: string; title: string; file_type: string; file_size: number; valid_until: string | null; created_at: string };
type Hist = { by_year: { year: string; drives: number; applications: number; shortlisted: number; offered: number; joined: number }[];
  offers: { year: string; offers: number; accepted: number; median_ctc: number | null; max_ctc: number | null }[] };

export default async function CompanyPage({ params }: { params: Promise<{ id: string }> }) {
  const c = await requireOffice();
  const id = Number((await params).id);
  if (!Number.isInteger(id) || id <= 0) notFound();
  const L = loose(c.db);
  const { data: co } = await L.from("company").select("id, name, sector, website, size, hq, tier, status, blacklist_reason, owner_user, notes")
    .eq("id", id).eq("org_id", c.org.id).maybeSingle();
  if (!co) notFound();
  const [contacts, notes, files, hist, jobs, drives, people] = await Promise.all([
    L.from("contact").select("id, name, role, email, phone, is_primary").eq("company_id", id).order("is_primary", { ascending: false }).order("name"),
    L.from("interaction").select("id, kind, note, happened_on, next_follow_up, follow_up_done").eq("company_id", id).order("happened_on", { ascending: false }).order("id", { ascending: false }).limit(50),
    L.from("company_file").select("id, kind, title, file_type, file_size, valid_until, created_at").eq("company_id", id).order("created_at", { ascending: false }),
    L.rpc("company_history", { p_company: id }),
    L.from("job").select("id, title, kind, status, ctc_min, ctc_max, stipend").eq("company_id", id).order("created_at", { ascending: false }).limit(50),
    L.from("drive").select("id, title, kind, status, starts_on").eq("company_id", id).order("starts_on", { ascending: false, nullsFirst: false }).limit(50),
    c.isStaff ? L.rpc("staff_people", { p_org: c.org.id }) : Promise.resolve({ data: [] }),
  ]);
  const can = c.isStaff;
  const h = (hist.data ?? { by_year: [], offers: [] }) as Hist;
  const blacklisted = co.status === "blacklisted";
  return (
    <div className="space-y-4">
      <PageHeader title={co.name} sub={<><Status tone={companyTone(co.status)}>{COMPANY_STATUS[co.status]}</Status> · {COMPANY_TIER[co.tier]}{co.sector ? ` · ${co.sector}` : ""}</>}>
        <Link href="/office/companies" className={btnGhost}>All companies</Link>
        {can && !blacklisted && <Link href={`/office/drives?company=${id}`} className={btnGhost}>Plan a drive</Link>}
        {can && !blacklisted && <Link href={`/office/jobs?company=${id}`} className={btnGhost}>Add a job</Link>}
        {can && !blacklisted && <Link href={`/office/recruiters?company=${id}`} className={btnGhost}>Invite recruiters</Link>}
      </PageHeader>
      {blacklisted && <p role="status" className="rounded-md border border-cx-line bg-cx-card px-4 py-2.5 text-[13.5px] text-cx-bad">Blacklisted: {co.blacklist_reason}. No new jobs, drives or applications.</p>}

      <Section title="History with you" desc="Applications and offers per academic year (June to May). Median CTC counts accepted or joined offers.">
        {h.by_year.length || h.offers.length ? (
          <div className="grid gap-4 sm:grid-cols-2 text-[13.5px]">
            <Table head={[{ label: "Year" }, { label: "Drives", right: true }, { label: "Applied", right: true }, { label: "Shortlisted", right: true }, { label: "Offered", right: true }, { label: "Joined", right: true }]}>
              {h.by_year.map((y) => <tr key={y.year}><td className={td}>{y.year}</td><td className={td + " text-right"}>{y.drives}</td><td className={td + " text-right"}>{y.applications}</td><td className={td + " text-right"}>{y.shortlisted}</td><td className={td + " text-right"}>{y.offered}</td><td className={td + " text-right"}>{y.joined}</td></tr>)}
            </Table>
            <Table head={[{ label: "Year" }, { label: "Offers", right: true }, { label: "Accepted", right: true }, { label: "Median CTC", right: true }, { label: "Highest", right: true }]}>
              {h.offers.map((y) => <tr key={y.year}><td className={td}>{y.year}</td><td className={td + " text-right"}>{y.offers}</td><td className={td + " text-right"}>{y.accepted}</td><td className={td + " text-right"}>{y.median_ctc != null ? inr(y.median_ctc) : ""}</td><td className={td + " text-right"}>{y.max_ctc != null ? inr(y.max_ctc) : ""}</td></tr>)}
            </Table>
          </div>
        ) : <p className="text-[13.5px] text-cx-muted">No drives or offers yet.</p>}
      </Section>

      <div className="grid gap-4 lg:grid-cols-2">
        <Section title="Jobs" flush>
          {(jobs.data ?? []).length ? (
            <ul className="divide-y divide-cx-line">{(jobs.data as { id: number; title: string; kind: string; status: string; ctc_min: number | null; ctc_max: number | null; stipend: number | null }[]).map((j) => (
              <li key={j.id} className="flex items-center justify-between gap-2 px-5 py-2.5 text-[13.5px]">
                <span><Link href={`/office/jobs/${j.id}`} className={linkCls}>{j.title}</Link><span className="text-cx-muted"> · {JOB_KIND[j.kind]} · {ctcText(j)}</span></span>
                <Status tone={jobTone(j.status)}>{JOB_STATUS[j.status]}</Status></li>))}</ul>
          ) : <Empty>No jobs yet.</Empty>}
        </Section>
        <Section title="Drives" flush>
          {(drives.data ?? []).length ? (
            <ul className="divide-y divide-cx-line">{(drives.data as { id: number; title: string | null; status: string; starts_on: string | null }[]).map((d) => (
              <li key={d.id} className="flex items-center justify-between gap-2 px-5 py-2.5 text-[13.5px]">
                <span><Link href={`/office/drives/${d.id}`} className={linkCls}>{d.title ?? co.name}</Link><span className="text-cx-muted">{d.starts_on ? ` · ${fmtDate(d.starts_on)}` : ""}</span></span>
                <Status tone={driveTone(d.status)}>{DRIVE_STATUS[d.status]}</Status></li>))}</ul>
          ) : <Empty>No drives yet.</Empty>}
        </Section>
      </div>

      <Section title="Contacts" flush>
        {(contacts.data ?? []).length ? (
          <Table head={[{ label: "Name" }, { label: "Role" }, { label: "Email" }, { label: "Phone" }, { label: "" }]}>
            {(contacts.data as Contact[]).map((t) => (
              <tr key={t.id}>
                <td className={td}>{t.name}{t.is_primary && <span className="ml-2 text-[12px] text-cx-muted">Primary</span>}</td>
                <td className={td}>{t.role}</td><td className={td}>{t.email}</td><td className={td}>{t.phone}</td>
                <td className={td + " text-right"}>{can && <ActionForm action={deleteContact}><input type="hidden" name="id" value={t.id} /><input type="hidden" name="company" value={id} /><Submit className={btnQuiet} pending="Removing">Remove</Submit></ActionForm>}</td>
              </tr>
            ))}
          </Table>
        ) : <Empty>No contacts yet.</Empty>}
        {can && (
          <div className="border-t border-cx-line px-5 py-4">
            <ActionForm action={saveContact} reset className="grid gap-3 sm:grid-cols-5">
              <input type="hidden" name="company" value={id} />
              <div><label className={labelCls}>Name</label><input name="name" required maxLength={150} className={inputCls} /></div>
              <div><label className={labelCls}>Role</label><input name="role" maxLength={120} className={inputCls} placeholder="HR manager" /></div>
              <div><label className={labelCls}>Email</label><input name="email" type="email" maxLength={254} className={inputCls} /></div>
              <div><label className={labelCls}>Phone</label><input name="phone" maxLength={20} className={inputCls} /></div>
              <div className="flex items-end gap-3"><label className="flex items-center gap-1.5 text-[13px]"><input type="checkbox" name="is_primary" /> Primary</label><Submit className={btnPrimary}>Add contact</Submit></div>
            </ActionForm>
          </div>
        )}
      </Section>

      <Section title="Notes and follow-ups" flush>
        {can && (
          <div className="border-b border-cx-line px-5 py-4">
            <ActionForm action={addInteraction} reset className="grid gap-3 sm:grid-cols-4">
              <input type="hidden" name="company" value={id} />
              <div><label className={labelCls}>Kind</label><select name="kind" className={inputCls}>{Object.entries(INTERACTION_KIND).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></div>
              <div><label className={labelCls}>On</label><input name="happened_on" type="date" className={inputCls} /></div>
              <div><label className={labelCls}>Next follow-up</label><input name="next_follow_up" type="date" className={inputCls} /></div>
              <div className="sm:col-span-4"><label className={labelCls}>Note</label><textarea name="note" required rows={2} maxLength={3000} className={inputCls} /></div>
              <div className="sm:col-span-4"><Submit className={btnPrimary}>Add note</Submit> <span className="ml-2 text-[12.5px] text-cx-muted">A new note closes this company&apos;s open follow-up.</span></div>
            </ActionForm>
          </div>
        )}
        {(notes.data ?? []).length ? (
          <ul className="divide-y divide-cx-line">{(notes.data as Note[]).map((n) => (
            <li key={n.id} className="px-5 py-2.5 text-[13.5px]">
              <div className="text-[12.5px] text-cx-muted">{fmtDate(n.happened_on)} · {INTERACTION_KIND[n.kind] ?? n.kind}{n.next_follow_up ? ` · follow up ${fmtDate(n.next_follow_up)}${n.follow_up_done ? " (done)" : ""}` : ""}</div>
              <p className="whitespace-pre-wrap text-cx-text">{n.note}</p>
            </li>))}</ul>
        ) : <Empty>No notes yet.</Empty>}
      </Section>

      <Section title="MoUs and files" flush>
        {(files.data ?? []).length ? (
          <Table head={[{ label: "File" }, { label: "Kind" }, { label: "Valid until" }, { label: "Size", right: true }, { label: "" }]}>
            {(files.data as FileRow[]).map((f) => (
              <tr key={f.id}>
                <td className={td}><a href={fileUrl("company_file", f.id)} className={linkCls} target="_blank" rel="noopener">{f.title}</a></td>
                <td className={td}>{FILE_KIND[f.kind] ?? f.kind}</td>
                <td className={td}>{f.valid_until ? fmtDate(f.valid_until) : ""}</td>
                <td className={td + " text-right"}>{Math.ceil(f.file_size / 1024)} KB</td>
                <td className={td + " text-right"}>{can && <ActionForm action={removeCompanyFile}><input type="hidden" name="id" value={f.id} /><input type="hidden" name="company" value={id} /><Submit className={btnQuiet} pending="Removing">Remove</Submit></ActionForm>}</td>
              </tr>
            ))}
          </Table>
        ) : <Empty>No files yet.</Empty>}
        {can && <div className="border-t border-cx-line px-5 py-4"><CompanyFileUpload companyId={id} /></div>}
      </Section>

      {can && (
        <Section title="Details">
          <CompanyForm action={saveCompany} c={co as CompanyRow} people={((people.data ?? []) as { user_id: string; name: string }[])} submit="Save" />
        </Section>
      )}
      {c.isHead && (
        <Section title={blacklisted ? "Lift the blacklist" : "Blacklist"} desc={blacklisted ? undefined : "Stops new jobs, drives and applications for this company. Past records stay."}>
          <ActionForm action={blacklistCompany} className="flex flex-wrap items-end gap-3">
            <input type="hidden" name="id" value={id} /><input type="hidden" name="on" value={blacklisted ? "0" : "1"} />
            {!blacklisted && <div className="min-w-[280px] flex-1"><label className={labelCls}>Reason</label><input name="reason" required minLength={5} maxLength={500} className={inputCls} /></div>}
            <Submit className={blacklisted ? btnGhost : btnDanger}>{blacklisted ? "Lift blacklist" : "Blacklist company"}</Submit>
          </ActionForm>
        </Section>
      )}
    </div>
  );
}
