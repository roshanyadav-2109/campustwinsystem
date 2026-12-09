import Link from "next/link";
import { messScope, MEALS, SERVICE_LABEL, mealsText } from "@/lib/mess/data";
import { fmtDate, todayIST } from "@/lib/format";
import { PageHeader, Section, Empty, Table, td, inputCls, labelCls, btnPrimary, btnGhost, Status } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { sickRequest, sickStep } from "../actions";
import { Hidden, MessFrame, NoMess } from "../parts";

export const metadata = { title: "Sick meals" };

type S = { id: number; student_id: number; name: string; room: string | null; from_date: string; to_date: string; meals: number; service: string; status: string; by_family: boolean; created_at: string };
type P = { student_id: number; name: string; to_date: string | null };

const STATUS: Record<string, string> = { requested: "Asked", accepted: "Arranged", declined: "Declined", cancelled: "Cancelled", done: "Done" };

// Sick-meal requests: the warden (or the family) asks; the mess arranges a light diet or room delivery. Only the days,
// meals and kind of service are kept: no reason and nothing medical.
export default async function Sick({ searchParams }: { searchParams: Promise<{ m?: string; all?: string }> }) {
  const sp = await searchParams;
  const s = await messScope(sp);
  if (!s.mess) return <><PageHeader title="Sick meals" /><NoMess /></>;
  const today = todayIST();
  const [{ data }, { data: mem }] = await Promise.all([
    s.ldb.rpc("ops_mess_sick_list", { p_mess: s.mess.unit_id, p_open: sp.all !== "1" }),
    s.canAct ? s.ldb.rpc("ops_mess_members", { p_mess: s.mess.unit_id, p_all: false }) : Promise.resolve({ data: [] }),
  ]);
  const rows = (data ?? []) as S[];
  const members = (mem ?? []) as P[];
  return (
    <>
      <PageHeader title="Sick meals" sub="Light diet or meals taken to the room. Wardens ask from here or the family asks in CampusTwin.">
        <Link href={`/mess/sick${s.qs}${sp.all === "1" ? "" : "&all=1"}`} className="text-[13px] font-medium text-cx-link hover:underline">{sp.all === "1" ? "Open only" : "Show all"}</Link>
      </PageHeader>
      <MessFrame s={s} at="/sick" />
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_320px]">
        <Section flush>
          {rows.length ? (
            <Table head={[{ label: "Student" }, { label: "Days" }, { label: "Meals" }, { label: "Service" }, { label: "Status" }, { label: "" }]}>
              {rows.map((r) => (
                <tr key={r.id}>
                  <td className={td}><span className="font-medium text-cx-text">{r.name}</span>{r.room && <span className="block text-[12.5px] text-cx-muted">{r.room}</span>}</td>
                  <td className={`${td} whitespace-nowrap`}>{fmtDate(r.from_date)}{r.to_date !== r.from_date ? ` to ${fmtDate(r.to_date)}` : ""}</td>
                  <td className={td}>{mealsText(r.meals)}</td>
                  <td className={td}>{SERVICE_LABEL[r.service]}{r.by_family && <span className="block text-[12px] text-cx-muted">asked by the family</span>}</td>
                  <td className={td}><Status tone={r.status === "requested" ? "warn" : r.status === "accepted" ? "ok" : "off"}>{STATUS[r.status]}</Status></td>
                  <td className={`${td} text-right`}>
                    {s.canAct && (
                      <div className="flex justify-end gap-1.5">
                        {r.status === "requested" && <><Step id={r.id} step="accept" label="Arrange" primary /><Step id={r.id} step="decline" label="Decline" /></>}
                        {r.status === "accepted" && <Step id={r.id} step="done" label="Done" />}
                        {(r.status === "requested" || r.status === "accepted") && <Step id={r.id} step="cancel" label="Cancel" />}
                      </div>
                    )}
                  </td>
                </tr>
              ))}
            </Table>
          ) : <Empty>No sick-meal requests.</Empty>}
        </Section>
        {s.canAct && (
          <Section title="Ask for sick meals">
            <ActionForm action={sickRequest} className="space-y-3" reset>
              <div><label className={labelCls} htmlFor="student">Student</label>
                <select id="student" name="student" className={inputCls} required>{members.map((p) => <option key={p.student_id} value={p.student_id}>{p.name}</option>)}</select></div>
              <div className="grid grid-cols-2 gap-2">
                <div><label className={labelCls} htmlFor="from">From</label><input required id="from" name="from" type="date" defaultValue={today} className={inputCls} /></div>
                <div><label className={labelCls} htmlFor="to">To</label><input id="to" name="to" type="date" required defaultValue={today} className={inputCls} /></div>
              </div>
              <div className="flex flex-wrap gap-3 text-[13px]">{MEALS.map(([k, l, b]) => <label key={k} className="flex items-center gap-1.5"><input type="checkbox" name="meals" value={b} defaultChecked />{l}</label>)}</div>
              <div><label className={labelCls} htmlFor="service">Service</label>
                <select id="service" name="service" className={inputCls}>{Object.entries(SERVICE_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></div>
              <Submit className={`${btnPrimary} w-full`} pending="Saving">Ask</Submit>
              <p className="text-[12px] text-cx-faint">Up to 15 days. No reason or illness is written here.</p>
            </ActionForm>
          </Section>
        )}
      </div>
    </>
  );
}

function Step({ id, step, label, primary }: { id: number; step: string; label: string; primary?: boolean }) {
  return <ActionForm action={sickStep}><Hidden name="id" value={id} /><Hidden name="step" value={step} /><Submit className={primary ? btnPrimary : btnGhost} pending="Saving">{label}</Submit></ActionForm>;
}
