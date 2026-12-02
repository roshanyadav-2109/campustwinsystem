import Link from "next/link";
import { requireOffice } from "@/lib/context";
import { loose } from "@/lib/loose";
import { fmtDate } from "@/lib/format";
import { meetOn } from "@/lib/meeting-config";
import { DRIVE_KIND, DRIVE_STATUS, driveTone, istShort } from "@/lib/drive";
import { PageHeader, Section, Empty, Status, Table, td, linkCls, inputBase, btnGhost, btnPrimary } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { DriveForm } from "@/components/drive-form";
import { disconnectCalendar, saveDrive } from "./actions";

export const metadata = { title: "Drives" };
export const dynamic = "force-dynamic";

const MEET_MSG: Record<string, string> = {
  connected: "Calendar connected.", failed: "The calendar could not be connected.", norefresh: "The provider did not give lasting access. Connect again and allow offline access.",
  denied: "Only the TPO head can connect a calendar.", off: "Video links through this calendar are not switched on for Eternity Placement yet.",
};
const PAGE = 50;
type Row = { id: number; title: string | null; kind: string; status: string; starts_on: string | null; registration_deadline: string | null; venue: string | null; company_id: number };

export default async function Drives({ searchParams }: { searchParams: Promise<{ status?: string; company?: string; meet?: string; page?: string }> }) {
  const c = await requireOffice();
  const sp = await searchParams;
  const status = sp.status && DRIVE_STATUS[sp.status] ? sp.status : null;
  const company = Number(sp.company) || null;
  const page = Math.max(0, Number(sp.page) || 0);
  const L = loose(c.db);
  let q = L.from("drive").select("id, title, kind, status, starts_on, registration_deadline, venue, company_id", { count: "exact" }).eq("org_id", c.org.id);
  if (status) q = q.eq("status", status);
  if (company) q = q.eq("company_id", company);
  const [drives, cos, conn] = await Promise.all([
    q.order("starts_on", { ascending: false, nullsFirst: true }).order("id", { ascending: false }).range(page * PAGE, page * PAGE + PAGE - 1),
    L.from("company").select("id, name, status").eq("org_id", c.org.id).order("name").limit(1000),
    c.isStaff ? L.from("meeting_conn").select("provider, account").eq("org_id", c.org.id) : Promise.resolve({ data: [] }),
  ]);
  const companies = (cos.data ?? []) as { id: number; name: string; status: string }[];
  const name = new Map(companies.map((x) => [x.id, x.name]));
  const rows = (drives.data ?? []) as Row[];
  const total = drives.count ?? rows.length;
  const connected = new Map(((conn.data ?? []) as { provider: string; account: string | null }[]).map((x) => [x.provider, x.account]));
  const qs = (p: number) => `?${new URLSearchParams({ ...(status ? { status } : {}), ...(company ? { company: String(company) } : {}), page: String(p) })}`;
  return (
    <div className="space-y-4">
      <PageHeader title="Drives" sub="Plan drives, open registration, run rounds and interviews.">
        {c.isStaff && <Link href="/office/drives/new" className={btnPrimary}>Set up a drive</Link>}
        <Link href="/office/calendar" className={btnGhost}>Calendar</Link>
        <a href={`/api/ics?org=${c.org.id}&office=1`} className={btnGhost}>Calendar file</a>
      </PageHeader>
      {sp.meet && MEET_MSG[sp.meet] && <p role="status" className="rounded-md border border-cx-line bg-cx-card px-4 py-2.5 text-[13.5px] text-cx-text-2">{MEET_MSG[sp.meet]}</p>}
      <Section title={`Drives (${total})`} flush right={
        <form className="flex flex-wrap gap-2">
          <select name="status" defaultValue={status ?? ""} className={inputBase}><option value="">Any status</option>{Object.entries(DRIVE_STATUS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
          <select name="company" defaultValue={company ?? ""} className={inputBase + " max-w-48"}><option value="">Any company</option>{companies.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select>
          <button className={btnGhost}>Filter</button>
        </form>}>
        {rows.length ? (
          <Table head={[{ label: "Drive" }, { label: "Kind" }, { label: "When" }, { label: "Registration closes" }, { label: "Status" }]}>
            {rows.map((d) => (
              <tr key={d.id}>
                <td className={td}><Link href={`/office/drives/${d.id}`} className={linkCls}>{d.title ?? name.get(d.company_id) ?? "Drive"}</Link><div className="text-[12.5px] text-cx-muted">{name.get(d.company_id)}{d.venue ? ` · ${d.venue}` : ""}</div></td>
                <td className={td}>{DRIVE_KIND[d.kind]}</td>
                <td className={td}>{d.starts_on ? fmtDate(d.starts_on) : "Not set"}</td>
                <td className={td}>{d.registration_deadline ? istShort(d.registration_deadline) : ""}</td>
                <td className={td}><Status tone={driveTone(d.status)}>{DRIVE_STATUS[d.status]}</Status></td>
              </tr>
            ))}
          </Table>
        ) : <Empty>No drives match.</Empty>}
        {total > PAGE && (
          <div className="flex justify-between px-5 py-3 text-[13px]">
            {page > 0 ? <Link href={qs(page - 1)} className={linkCls}>Previous</Link> : <span />}
            {(page + 1) * PAGE < total ? <Link href={qs(page + 1)} className={linkCls}>Next</Link> : <span />}
          </div>
        )}
      </Section>
      {c.isStaff && (
        <Section title="Plan a drive" desc="Quick form. To add the job, who can apply and the rounds at the same time, use Set up a drive.">
          <DriveForm action={saveDrive} companies={companies.filter((x) => x.status !== "blacklisted")} companyId={company} submit="Plan drive" />
        </Section>
      )}
      {c.isStaff && (
        <Section title="Interview calendar" desc="Connect the institution's own Google or Microsoft account to make Meet or Teams links for online rounds and interviews. Or paste any link (Zoom, Webex) on a round.">
          <div className="space-y-2 text-[14px]">
            {(["google", "microsoft"] as const).map((p) => (
              <div key={p} className="flex flex-wrap items-center justify-between gap-3">
                <span>{p === "google" ? "Google Meet" : "Microsoft Teams"}: {connected.has(p) ? <Status tone="ok">Connected{connected.get(p) ? ` (${connected.get(p)})` : ""}</Status> : <Status tone="off">{meetOn(p) ? "Not connected" : "Not switched on yet"}</Status>}</span>
                <span className="flex gap-2">
                  {c.isHead && meetOn(p) && <a href={`/api/meetings/connect?provider=${p}`} className={btnGhost}>{connected.has(p) ? "Connect again" : "Connect"}</a>}
                  {c.isHead && connected.has(p) && <ActionForm action={disconnectCalendar}><input type="hidden" name="provider" value={p} /><Submit className={btnGhost} pending="Disconnecting">Disconnect</Submit></ActionForm>}
                </span>
              </div>
            ))}
          </div>
        </Section>
      )}
    </div>
  );
}
