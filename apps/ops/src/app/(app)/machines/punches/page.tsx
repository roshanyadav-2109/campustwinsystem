import Link from "next/link";
import { redirect } from "next/navigation";
import { getOpsCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { fmtTime, todayIST } from "@/lib/format";
import { SectionTabs } from "@/lib/library/ui";
import { PageHeader, Section, Empty, Table, td, inputBase, btnGhost, Status } from "@/components/ui";
import { MACHINE_TABS, placeLabel, type Machine } from "@/lib/machines";

export const metadata = { title: "Machine punches" };
export const dynamic = "force-dynamic";

type Punch = { id: number; at: string; device_id: number | null; device: string; place_kind: string; code: string; student_id: number | null;
  student: string | null; class: string | null; direction: string | null; outcome: string | null };
type Report = { device_id: number | null; device: string; place_kind: string; punches: number; students: number; ins: number; outs: number;
  unmatched: number; repeats: number; first_at: string | null; last_at: string | null };

// Student punches of one day: a short report per machine, then every punch (one machine or all).
export default async function MachinePunches({ searchParams }: { searchParams: Promise<{ d?: string; dev?: string }> }) {
  const ctx = await getOpsCtx();
  // the IT coordinator alone sees the machines, never who punched (0975); the database refuses them too
  if (ctx.itOnly) redirect("/machines");
  if (!ctx.admin) redirect("/home");
  const sp = await searchParams;
  const day = /^\d{4}-\d{2}-\d{2}$/.test(sp.d ?? "") ? sp.d! : todayIST();
  const dev = /^\d+$/.test(sp.dev ?? "") ? Number(sp.dev) : null;
  const ldb = loose(ctx.db);
  const [{ data: rep }, { data: pun }, { data: listData }] = await Promise.all([
    ldb.rpc("ops_machine_day_report", { p_day: day }),
    ldb.rpc("ops_machine_punches", { p_day: day, p_device: dev }),
    ldb.rpc("ops_machine_list"),
  ]);
  const report = ((rep ?? []) as Report[]);
  const punches = ((pun ?? []) as Punch[]);
  const machines = ((listData ?? []) as Machine[]).filter((m) => m.for_students);
  const qs = (d: string, m: number | null) => `/machines/punches?d=${d}${m ? `&dev=${m}` : ""}`;
  return (
    <div className="max-w-[1080px]">
      <PageHeader title="Machine punches" sub="Students' punches as the machines sent them, and what each one did." />
      <SectionTabs items={MACHINE_TABS} at="/machines/punches" qs="" />
      <form action="/machines/punches" className="mb-3 flex flex-wrap items-center gap-2">
        <input type="date" name="d" defaultValue={day} aria-label="Day" className={inputBase} />
        <select name="dev" defaultValue={dev ?? ""} aria-label="Machine" className={inputBase}>
          <option value="">Every machine</option>
          {machines.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
        </select>
        <button className={btnGhost}>Show</button>
        {day !== todayIST() && <Link className={btnGhost} href={qs(todayIST(), dev)}>Today</Link>}
      </form>

      <Section flush title="By machine">
        {report.length ? (
          <Table head={[{ label: "Machine" }, { label: "Students", right: true }, { label: "In", right: true }, { label: "Out", right: true }, { label: "Unmatched", right: true }, { label: "Repeats", right: true }, { label: "First" }, { label: "Last" }]}>
            {report.map((r) => (
              <tr key={String(r.device_id) + r.device}>
                <td className={td}>{r.device_id ? <Link className="font-medium text-cx-link hover:underline" href={qs(day, r.device_id)}>{r.device}</Link> : r.device}<div className="text-[12.5px] text-cx-muted">{placeLabel(r.place_kind)}</div></td>
                <td className={`${td} text-right`}>{r.students}</td>
                <td className={`${td} text-right`}>{r.ins}</td>
                <td className={`${td} text-right`}>{r.outs}</td>
                <td className={`${td} text-right`}>{r.unmatched > 0 ? <Link className="text-cx-warn hover:underline" href="/machines/unmatched">{r.unmatched}</Link> : 0}</td>
                <td className={`${td} text-right`}>{r.repeats}</td>
                <td className={td}>{r.first_at ? fmtTime(r.first_at) : ""}</td>
                <td className={td}>{r.last_at ? fmtTime(r.last_at) : ""}</td>
              </tr>
            ))}
          </Table>
        ) : <Empty>No student punches on this day.</Empty>}
      </Section>

      <Section flush title={`${punches.length} punch${punches.length === 1 ? "" : "es"}${punches.length >= 3000 ? " (first 3,000)" : ""}`}>
        {punches.length ? (
          <Table head={[{ label: "Time" }, { label: "Machine" }, { label: "Student" }, { label: "Way" }, { label: "What happened" }]}>
            {punches.map((p) => (
              <tr key={p.id}>
                <td className={td}>{fmtTime(p.at)}</td>
                <td className={td}>{p.device}</td>
                <td className={td}>{p.student ? <>{p.student}{p.class ? <span className="ml-1 text-[12.5px] text-cx-muted">{p.class}</span> : null}</> : <span className="text-cx-muted">Code <code>{p.code}</code></span>}</td>
                <td className={td}>{p.direction === "in" ? "In" : p.direction === "out" ? "Out" : ""}</td>
                <td className={td}>{!p.student_id ? <Status tone="warn">Not matched</Status> : /without|Not an active|Suspended|Does not live/.test(p.outcome ?? "") ? <Status tone="bad">{p.outcome}</Status> : (p.outcome ?? "")}</td>
              </tr>
            ))}
          </Table>
        ) : <Empty>Nothing to show.</Empty>}
      </Section>
    </div>
  );
}
