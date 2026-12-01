import Link from "next/link";
import { redirect } from "next/navigation";
import { requireSetUp } from "@/lib/context";
import { loose } from "@/lib/loose";
import { fmtDate, fmtWhen } from "@/lib/format";
import { PAIR_LABEL } from "@/lib/mentor-match";
import { PageHeader, Section, Table, td, Status, Empty, Kpi, kpiStrip, btnPrimary, btnGhost, btnQuiet, inputCls, labelCls } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { createPair, saveProgram, closeProgram } from "../../mentoring/actions";

export const metadata = { title: "Manage mentoring" };
type P = { pair_id: number; status: string; mentor_name: string; mentee_name: string; program: string | null; started_at: string | null; sessions: number; hours: number; last_session: string | null; quiet: boolean; total: number };

// The coordinator view: pairs, quiet pairs, hours. Private notes are never shown here.
export default async function OfficeMentoring({ searchParams }: { searchParams: Promise<{ status?: string }> }) {
  const c = await requireSetUp();
  if (!c.isOffice) redirect("/home");
  const admin = c.isOfficeAdmin || c.isOwner;
  const st = (await searchParams).status || null;
  const L = loose(c.db);
  const [pairs, progs, mentors] = await Promise.all([
    L.rpc("mentor_coordinator", { p_org: c.org.id, p_status: st }),
    L.from("mentor_program").select("id, name, starts_on, ends_on, status").eq("org_id", c.org.id).order("starts_on", { ascending: false }),
    L.from("mentor_profile").select("member_id", { count: "exact", head: true }).eq("org_id", c.org.id).eq("active", true),
  ]);
  const rows = (pairs.data ?? []) as P[];
  const active = rows.filter((r) => r.status === "active").length; const quiet = rows.filter((r) => r.quiet).length;
  const hours = rows.reduce((n, r) => n + Number(r.hours), 0);
  return (
    <div className="space-y-4">
      <PageHeader title="Manage mentoring" sub="Programmes, pairs and how active they are."><Link href="/mentoring" className={btnGhost}>Member view</Link></PageHeader>
      <div className={kpiStrip}><Kpi label="Active mentors" value={mentors.count ?? 0} /><Kpi label="Active pairs" value={active} /><Kpi label="Quiet pairs" value={quiet} sub="no session in 30 days" /><Kpi label="Hours mentored" value={hours.toFixed(1)} /></div>
      <Section title="Pairs" right={<span className="flex gap-2 text-[13px]">{[["", "All"], ["active", "Active"], ["requested", "Waiting"], ["completed", "Completed"]].map(([v, l]) => <Link key={v} href={v ? `/office/mentoring?status=${v}` : "/office/mentoring"} className={`${(st ?? "") === v ? "font-semibold text-cx-text" : "text-cx-link"} hover:underline`}>{l}</Link>)}</span>} flush>
        {rows.length ? (
          <Table head={[{ label: "Mentor" }, { label: "Mentee" }, { label: "Programme" }, { label: "Sessions" }, { label: "Hours" }, { label: "Last session" }, { label: "Status" }]}>
            {rows.map((r) => (
              <tr key={r.pair_id}>
                <td className={td}>{r.mentor_name}</td><td className={td}>{r.mentee_name}</td><td className={td}>{r.program ?? ""}</td><td className={td}>{r.sessions}</td><td className={td}>{r.hours}</td>
                <td className={td}>{r.last_session ? fmtWhen(r.last_session) : ""}</td>
                <td className={td}>{r.quiet ? <Status tone="warn">Quiet</Status> : <Status tone={r.status === "active" ? "ok" : "off"}>{PAIR_LABEL[r.status] ?? r.status}</Status>}</td>
              </tr>
            ))}
          </Table>
        ) : <Empty>No pairs yet.</Empty>}
      </Section>
      {admin && (
        <Section title="Pair two people" desc="Use the alumnus numbers from Alumni records. The mentor must be a verified alumnus.">
          <ActionForm action={createPair} reset className="grid gap-3 sm:grid-cols-4">
            <div><label className={labelCls} htmlFor="mentor_id">Mentor number</label><input id="mentor_id" name="mentor_id" inputMode="numeric" required className={inputCls} /></div>
            <div><label className={labelCls} htmlFor="mentee_id">Mentee number</label><input id="mentee_id" name="mentee_id" inputMode="numeric" required className={inputCls} /></div>
            <div className="sm:col-span-2"><label className={labelCls} htmlFor="goals">Goals (optional)</label><input id="goals" name="goals" maxLength={1000} className={inputCls} /></div>
            <div><Submit className={btnPrimary} pending="Pairing">Pair</Submit></div>
          </ActionForm>
        </Section>
      )}
      <Section title="Programmes" desc="A cycle with dates. New pairs made while one is open join it.">
        <ul className="mb-3 space-y-1 text-[14px]">
          {((progs.data ?? []) as { id: number; name: string; starts_on: string; ends_on: string; status: string }[]).map((p) => (
            <li key={p.id} className="flex items-center justify-between gap-3"><span>{p.name} <span className="text-cx-muted">{fmtDate(p.starts_on)} to {fmtDate(p.ends_on)}</span></span>
              <span className="flex items-center gap-3"><Status tone={p.status === "open" ? "ok" : "off"}>{p.status === "open" ? "Open" : "Closed"}</Status>
                {admin && p.status === "open" && <ActionForm action={closeProgram}><input type="hidden" name="id" value={p.id} /><Submit className={btnQuiet} pending="…">Close</Submit></ActionForm>}</span></li>
          ))}
        </ul>
        {admin && (
          <ActionForm action={saveProgram} reset className="grid gap-3 sm:grid-cols-4">
            <div><label className={labelCls} htmlFor="pn">Name</label><input id="pn" name="name" required maxLength={120} className={inputCls} /></div>
            <div><label className={labelCls} htmlFor="ps">Starts</label><input id="ps" name="starts_on" type="date" required className={inputCls} /></div>
            <div><label className={labelCls} htmlFor="pe">Ends</label><input id="pe" name="ends_on" type="date" required className={inputCls} /></div>
            <div className="self-end"><Submit className={btnGhost} pending="Saving">Add programme</Submit></div>
          </ActionForm>
        )}
      </Section>
    </div>
  );
}
