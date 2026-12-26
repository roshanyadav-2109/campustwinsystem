import { requireBooks } from "@/lib/context";
import { loose } from "@/lib/loose";
import { todayIST, fyOf, fmtDate, amt } from "@/lib/format";
import { PageHeader, Section, Table, td, inputCls, inputBase, labelCls, btnPrimary, btnGhost, btnDanger, Status } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { lockPeriod, closeYear, reopenYear } from "../ledger-actions";

export const metadata = { title: "Lock months and close the year" };

type Period = { month: string; status: string; reason: string | null };
type Close = { fy: string; surplus: string; closed_at: string; override_reason: string | null; reopened_at: string | null; reopen_reason: string | null };

export default async function YearClose({ searchParams }: { searchParams: Promise<{ fy?: string }> }) {
  const { db, org, isAdmin } = await requireBooks();
  const sp = await searchParams;
  const here = fyOf(todayIST()).label;
  const fy = /^\d{4}-\d{2}$/.test(sp.fy ?? "") ? sp.fy! : here;
  const y = Number(fy.slice(0, 4));
  const l = loose(db);
  const [{ data: periods }, { data: closes }, { data: blockers }] = await Promise.all([
    l.from("period").select("month, status, reason").eq("org_id", org.id).gte("month", `${y}-04-01`).lte("month", `${y + 1}-03-01`).limit(12),
    l.from("year_close").select("fy, surplus, closed_at, override_reason, reopened_at, reopen_reason").eq("org_id", org.id).order("closed_at", { ascending: false }).limit(20),
    l.rpc("year_close_blockers", { p_org: org.id, p_fy: fy }),
  ]);
  const status = new Map(((periods ?? []) as Period[]).map((p) => [p.month, p]));
  const history = (closes ?? []) as Close[];
  const active = history.find((c) => c.fy === fy && !c.reopened_at);
  const months = Array.from({ length: 12 }, (_, i) => {
    const m = (3 + i) % 12; const yr = y + (3 + i >= 12 ? 1 : 0);
    return `${yr}-${String(m + 1).padStart(2, "0")}-01`;
  });
  const years = [y - 2, y - 1, y, y + 1].map((v) => `${v}-${String((v + 1) % 100).padStart(2, "0")}`);
  const open = ((blockers ?? []) as { blocker: string; detail: string }[]);

  return (
    <div>
      <PageHeader title="Lock months and close the year" sub="Lock a month once it is reconciled. Closing a year moves its surplus into the funds and locks all twelve months.">
        <form className="flex items-center gap-2">
          <label htmlFor="fy" className="sr-only">Financial year</label>
          <select id="fy" name="fy" defaultValue={fy} className={`${inputBase} w-auto`}>{years.map((v) => <option key={v} value={v}>{v}</option>)}</select>
          <button className={btnGhost}>Show</button>
        </form>
      </PageHeader>

      <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_380px]">
        <Section title={`Months of ${fy}`} flush>
          <Table head={[{ label: "Month" }, { label: "Status" }, { label: "" }]}>
            {months.map((m) => {
              const st = status.get(m)?.status ?? "open";
              return (
                <tr key={m}>
                  <td className={td}>{new Date(m + "T00:00:00Z").toLocaleDateString("en-IN", { month: "long", year: "numeric", timeZone: "UTC" })}</td>
                  <td className={td}><Status tone={st === "open" ? "ok" : st === "locked" ? "warn" : "off"}>{st === "open" ? "Open" : st === "locked" ? "Locked" : "Closed with the year"}</Status></td>
                  <td className={`${td} text-right`}>
                    {isAdmin && st === "open" && (
                      <ActionForm action={lockPeriod}><input type="hidden" name="month" value={m} /><input type="hidden" name="lock" value="1" /><Submit className={btnGhost} pending="...">Lock</Submit></ActionForm>
                    )}
                    {isAdmin && st === "locked" && (
                      <ActionForm action={lockPeriod} className="flex items-center justify-end gap-2">
                        <input type="hidden" name="month" value={m} /><input type="hidden" name="lock" value="0" />
                        <label htmlFor={`r${m}`} className="sr-only">Reason</label>
                        <input id={`r${m}`} name="reason" required minLength={5} maxLength={300} placeholder="Why unlock" className={`${inputBase} w-44`} />
                        <Submit className={btnGhost} pending="...">Unlock</Submit>
                      </ActionForm>
                    )}
                  </td>
                </tr>
              );
            })}
          </Table>
        </Section>

        <div className="space-y-4">
          <Section title={active ? `${fy} is closed` : `Close ${fy}`}>
            {active ? (
              <>
                <p className="text-[14px] text-cx-text-2">Closed on {fmtDate(active.closed_at.slice(0, 10))}. {Number(active.surplus) >= 0 ? "Surplus" : "Deficit"} of ₹{amt(Math.abs(Number(active.surplus)))} moved into the funds.{active.override_reason ? ` Closed with open items: ${active.override_reason}` : ""}</p>
                {isAdmin && (
                  <ActionForm action={reopenYear} className="mt-3 space-y-2">
                    <input type="hidden" name="fy" value={fy} />
                    <label htmlFor="reopen_reason" className={labelCls}>Reason for reopening</label>
                    <input id="reopen_reason" name="reason" required minLength={5} maxLength={300} className={inputCls} />
                    <Submit className={btnDanger} pending="Reopening">Reopen {fy}</Submit>
                  </ActionForm>
                )}
              </>
            ) : (
              <>
                {open.length ? (
                  <ul className="mb-3 space-y-1 text-[13.5px] text-cx-text-2">{open.map((b) => <li key={b.blocker}><Status tone="warn">{b.detail}</Status></li>)}</ul>
                ) : <p className="mb-3"><Status tone="ok">No open items</Status></p>}
                {isAdmin ? (
                  <ActionForm action={closeYear} className="space-y-2">
                    <input type="hidden" name="fy" value={fy} />
                    {open.length > 0 && (
                      <div><label htmlFor="override" className={labelCls}>Close anyway: reason</label><input id="override" name="override" required minLength={5} maxLength={300} className={inputCls} /></div>
                    )}
                    <Submit className={btnPrimary} pending="Closing">Close {fy}</Submit>
                  </ActionForm>
                ) : <p className="text-[13.5px] text-cx-muted">A finance head closes the year.</p>}
                <p className="mt-3 text-[12.5px] text-cx-muted">Closing writes one year-end entry that moves income and expense into each fund&apos;s surplus account, and locks all twelve months. Next year opens with the same balances.</p>
              </>
            )}
          </Section>
          {history.length > 0 && (
            <Section title="History" flush>
              <ul className="divide-y divide-cx-line">
                {history.map((c, i) => (
                  <li key={i} className="px-5 py-2.5 text-[13.5px]">
                    <span className="text-cx-text">{c.fy}</span> closed {fmtDate(c.closed_at.slice(0, 10))}
                    {c.reopened_at && <div className="text-[12.5px] text-cx-muted">Reopened {fmtDate(c.reopened_at.slice(0, 10))}: {c.reopen_reason}</div>}
                  </li>
                ))}
              </ul>
            </Section>
          )}
        </div>
      </div>
    </div>
  );
}
