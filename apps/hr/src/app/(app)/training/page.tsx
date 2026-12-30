import { Who } from "@/components/who";
import Link from "next/link";
import { redirect } from "next/navigation";
import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { fmtDate } from "@/lib/format";
import { TRAINING_LABEL } from "@/lib/recruit";
import { PageHeader, Section, Empty, Kpi, kpiStrip, Status, Table, td, tdHide, inputBase, btnGhost, btnQuiet } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { removeTraining, verifyTraining } from "./actions";
import { TrainingForm } from "./training-form";

export const metadata = { title: "Training" };

type Tr = {
  id: number; employee_id: number; title: string; kind: string; provider: string | null; from_date: string; to_date: string | null; hours: number | null;
  mode: string; certificate_key: string | null; verified_at: string | null;
};

export default async function Training({ searchParams }: { searchParams: Promise<{ e?: string; y?: string }> }) {
  const sp = await searchParams;
  const ctx = await getCtx();
  const db = loose(ctx.db);
  const { data: hrFlag } = await db.rpc("can_edit_records", { p_org: ctx.org.id });
  const hr = hrFlag === true;
  if (!hr && !ctx.employeeId) redirect("/home");

  let q = db.from("training").select("*").eq("org_id", ctx.org.id).order("from_date", { ascending: false }).limit(500);
  if (hr && sp.e && /^\d+$/.test(sp.e)) q = q.eq("employee_id", Number(sp.e));
  if (sp.y && /^\d{4}$/.test(sp.y)) q = q.gte("from_date", `${sp.y}-01-01`).lte("from_date", `${sp.y}-12-31`);
  const [{ data }, people] = await Promise.all([
    q,
    hr ? db.from("employee").select("id, full_name, code").eq("org_id", ctx.org.id).neq("status", "left").order("full_name").limit(1500) : Promise.resolve({ data: null }),
  ]);
  const rows = (data ?? []) as Tr[];
  const ids = [...new Set(rows.map((r) => r.employee_id))];
  const { data: emps } = ids.length ? await db.from("employee").select("id, full_name, code").in("id", ids) : { data: [] };
  const who = new Map<number, string>((emps ?? []).map((e: { id: number; full_name: string }) => [e.id, e.full_name]));
  const code = new Map<number, string>((emps ?? []).map((e: { id: number; code: string }) => [e.id, e.code]));
  const hours = rows.reduce((n, r) => n + Number(r.hours ?? 0), 0);
  const showWho = hr || rows.some((r) => r.employee_id !== ctx.employeeId);
  const year = new Date().getFullYear();

  return (
    <div className="max-w-[1000px]">
      <PageHeader title="Training" />
      <div className={kpiStrip}>
        <Kpi label="Trainings" value={rows.length} />
        <Kpi label="Hours" value={Math.round(hours * 10) / 10} />
        <Kpi label="Verified" value={rows.filter((r) => r.verified_at).length} />
        <Kpi label="With a certificate" value={rows.filter((r) => r.certificate_key).length} />
      </div>
      {hr && (
        <form method="get" className="mb-3 flex flex-wrap items-center gap-2">
          <select name="e" defaultValue={sp.e ?? ""} className={inputBase} aria-label="Person"><option value="">Everyone</option>{(people.data ?? []).map((p: { id: number; full_name: string; code: string }) => <option key={p.id} value={p.id}>{p.full_name} ({p.code})</option>)}</select>
          <select name="y" defaultValue={sp.y ?? ""} className={inputBase} aria-label="Year"><option value="">Every year</option>{[year, year - 1, year - 2, year - 3].map((y) => <option key={y} value={y}>{y}</option>)}</select>
          <button type="submit" className={btnGhost}>Show</button>
        </form>
      )}
      <Section flush>
        {rows.length ? (
          <Table head={[...(showWho ? [{ label: "Person" }, { label: "ID no.", hide: true }] : []), { label: "Programme" }, { label: "When" }, { label: "Hours", right: true }, { label: "Status" }, { label: "" }]}>
            {rows.map((r) => (
              <tr key={r.id} className="border-t border-cx-line align-top">
                {showWho && <><td className={td}><Who id={r.employee_id} name={who.get(r.employee_id) ?? "Staff member"} /></td><td className={tdHide}>{code.get(r.employee_id)}</td></>}
                <td className={td}>
                  <p className="font-medium text-cx-text">{r.title}</p>
                  <p className="text-[12.5px] text-cx-muted">{TRAINING_LABEL[r.kind]}{r.provider ? `, ${r.provider}` : ""}{r.mode === "online" ? ", online" : ""}</p>
                  {r.certificate_key && <Link href={`/training/${r.id}/certificate`} target="_blank" className="text-[12.5px] text-cx-link hover:underline">Certificate</Link>}
                </td>
                <td className={td}>{fmtDate(r.from_date)}{r.to_date ? ` to ${fmtDate(r.to_date)}` : ""}</td>
                <td className={`${td} text-right tabular-nums`}>{r.hours ?? ""}</td>
                <td className={td}>{r.verified_at ? <Status tone="ok">Verified</Status> : <Status tone="off">Not verified</Status>}</td>
                <td className={`${td} text-right`}>
                  <div className="flex flex-col items-end gap-1">
                    {hr && <ActionForm action={verifyTraining}><input type="hidden" name="id" value={r.id} /><input type="hidden" name="on" value={r.verified_at ? "0" : "1"} /><Submit className={btnQuiet} pending="Saving">{r.verified_at ? "Undo check" : "Verify"}</Submit></ActionForm>}
                    {(hr || (r.employee_id === ctx.employeeId && !r.verified_at)) && <ActionForm action={removeTraining}><input type="hidden" name="id" value={r.id} /><Submit className={btnQuiet} pending="Removing">Remove</Submit></ActionForm>}
                  </div>
                </td>
              </tr>
            ))}
          </Table>
        ) : <Empty>No training added yet.</Empty>}
      </Section>
      <div className="mt-4">
        <Section title="Add training">
          <TrainingForm people={hr ? (people.data ?? []) : null} selfId={ctx.employeeId} />
        </Section>
      </div>
    </div>
  );
}
