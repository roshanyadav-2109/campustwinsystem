/* eslint-disable @typescript-eslint/no-explicit-any */
import Link from "next/link";
import { ActionForm, Submit } from "@/components/action-form";
import { Empty, PageHeader, Section, Status, Table, btnGhost, btnPrimary, inputBase, labelCls, td, linkCls } from "@/components/ui";
import { requireDesk, fleet } from "@/lib/transport/data";
import { issuePasses, revokePass, verifyPass } from "../actions";
import { Btn } from "../_ui/forms";
import { VerifyPass } from "../_ui/verify";
import { qrSvg } from "@/lib/qr";

export const metadata = { title: "Bus passes" };
type SP = Promise<Record<string, string | string[] | undefined>>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";
const group = (c: string) => (c ? `${c.slice(0, 4)}-${c.slice(4, 8)}-${c.slice(8)}` : "");

// A pass per rider per year with a random 12-character code. The crew or the desk check it (typed or scanned);
// every check is logged (0317 bus_pass_scan). Print view: ?print=1 gives cards to cut out.
export default async function PassesPage({ searchParams }: { searchParams: SP }) {
  const t = await requireDesk();
  const sp = await searchParams;
  const f = await fleet(t);
  const route = Number(one(sp.route)) || f.routes[0]?.id || null;
  const r = f.routes.find((x) => x.id === route) ?? null;
  const print = one(sp.print) === "1";
  const write = !!r && t.writeGroups.some((g) => g.id === r.ops_unit_id);
  const { data } = r ? await t.ldb.rpc("ops_transport_riders", { p_route: r.id, p_q: null, p_limit: 200, p_offset: 0 }) : { data: [] };
  const riders = (data ?? []) as any[];
  const { data: passRows } = riders.length
    ? await t.ldb.schema("ops").from("bus_pass").select("id, student_id, valid_to, status").in("student_id", riders.map((x) => x.student_id)).eq("academic_year_id", t.yearId ?? 0)
    : { data: [] };
  const passOf = (sid: number) => ((passRows ?? []) as any[]).find((p) => p.student_id === sid);

  if (print && r) {
    return (
      <div>
        <div className="mb-4 flex items-center justify-between print:hidden">
          <PageHeader show title={`Bus passes: ${r.code} ${r.name}`} sub="Use the browser's Print. Withdrawn passes are left out." />
          <Link href={`/transport/passes?route=${r.id}`} className={btnGhost}>Back</Link>
        </div>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 print:grid-cols-3">
          {riders.filter((x) => x.pass_code && x.pass_status === "active").map((x) => (
            <div key={x.id} className="break-inside-avoid rounded-[10px] border border-cx-line-strong bg-white p-3 text-[12.5px]">
              <p className="text-[11px] uppercase text-cx-muted">{t.school.shortName ?? t.school.name}, Bus pass</p>
              <p className="mt-1 text-[14px] font-semibold text-cx-text">{x.student_name}</p>
              <p className="text-cx-text-2">{x.admission_no} {x.class_label && `${x.class_label}`}</p>
              <p className="text-cx-text-2">{x.route_code}, {x.pickup_name}</p>
              <div className="mt-2 flex items-center gap-3">
                {/* the QR holds the pass code itself: the crew's camera or a scanner reads it into Check a pass */}
                <span className="shrink-0" dangerouslySetInnerHTML={{ __html: qrSvg(x.pass_code, 84, "Bus pass code") }} />
                <p className="font-mono text-[15px] tracking-wider text-cx-text">{group(x.pass_code)}</p>
              </div>
              {passOf(x.student_id)?.valid_to && <p className="text-[11px] text-cx-muted">Valid until {passOf(x.student_id).valid_to}</p>}
            </div>
          ))}
        </div>
      </div>
    );
  }

  return (
    <div>
      <PageHeader title="Bus passes" sub="One pass per rider for the year." />
      <Section title="Check a pass">
        <VerifyPass action={verifyPass} buses={f.buses.map((b) => ({ id: b.id, code: b.code }))} />
      </Section>

      <form className="my-4 flex flex-wrap items-end gap-2" action="/transport/passes">
        <div><label className={labelCls} htmlFor="route">Route</label>
          <select id="route" name="route" defaultValue={route ?? ""} className={inputBase + " w-64"}>
            {f.routes.map((x) => <option key={x.id} value={x.id}>{x.code} {x.name}</option>)}
          </select></div>
        <button className={btnGhost}>Show</button>
        {r && <Link href={`/transport/passes?route=${r.id}&print=1`} className={btnGhost}>Print passes</Link>}
      </form>

      {r && write && (
        <div className="mb-4">
          <Section title="Issue passes" desc="Gives a pass to every rider of this route who has none. Riders whose pass was withdrawn get one again.">
            <ActionForm action={issuePasses} className="flex flex-wrap items-end gap-2">
              <input type="hidden" name="route_id" value={r.id} />
              <div><label className={labelCls} htmlFor="vt">Valid until (optional)</label><input id="vt" name="valid_to" type="date" className={inputBase} /></div>
              <Submit className={btnPrimary}>Issue passes</Submit>
            </ActionForm>
          </Section>
        </div>
      )}

      <Section title={r ? `Riders of ${r.code}` : "Riders"} flush>
        {riders.length === 0 ? <Empty>No riders.</Empty> : (
          <Table head={[{ label: "Pupil" }, { label: "Stop" }, { label: "Pass code" }, { label: "Status" }, { label: "" }]}>
            {riders.map((x) => {
              const p = passOf(x.student_id);
              return (
                <tr key={x.id}>
                  <td className={td}><span className="text-cx-text">{x.student_name}</span> <span className="text-cx-muted">{x.admission_no}</span></td>
                  <td className={td}>{x.pickup_name}</td>
                  <td className={`${td} font-mono`}>{group(x.pass_code ?? "")}</td>
                  <td className={td}>{!p ? <Status tone="off">No pass</Status> : p.status === "active" ? <Status tone="ok">Active</Status> : <Status tone="bad">Withdrawn</Status>}</td>
                  <td className={td}>
                    {write && (
                      <span className="flex gap-2">
                        <Btn action={issuePasses} fields={{ rider: x.id }} label={p ? "New code" : "Issue"} quiet confirm={p ? "The old code stops working. Make a new one?" : undefined} />
                        {p?.status === "active" && <Btn action={revokePass} fields={{ id: p.id }} label="Withdraw" quiet confirm={`Withdraw ${x.student_name}'s pass?`} />}
                      </span>
                    )}
                  </td>
                </tr>
              );
            })}
          </Table>
        )}
      </Section>
      {riders.length >= 200 && <p className="mt-2 text-[12.5px] text-cx-muted">Showing the first 200 riders. <Link href="/transport/riders" className={linkCls}>Riders</Link> lists all.</p>}
    </div>
  );
}
