import Link from "next/link";
import { feeCtx } from "@/lib/fees";
import { loose } from "@/lib/loose";
import { amt, fmtDate, todayIST } from "@/lib/format";
import { PageHeader, Section, Table, td, Empty, inputBase, btnGhost, btnPrimary, linkCls } from "@/components/ui";

export const metadata = { title: "Fee reminders" };
const PAGE = 100;
type Row = { payer_id: number; admission_no: string; name: string; class_key: string | null; section: string | null; guardian_name: string | null; phone: string | null; status: string;
  overdue: number; due_soon: number; oldest_due: string | null; days_overdue: number | null; next_due: string | null; reminders: number; last_reminder: string | null; total_rows: number };

// Who owes now and who falls due soon, with the letters already printed. Letters are printed and handed over or posted; nothing is sent from here.
export default async function Reminders({ searchParams }: { searchParams: Promise<{ asof?: string; ahead?: string; cls?: string; page?: string }> }) {
  const { db, org } = await feeCtx("all");
  const sp = await searchParams;
  const today = todayIST();
  const asOf = /^\d{4}-\d{2}-\d{2}$/.test(sp.asof ?? "") ? sp.asof! : today;
  const ahead = Math.min(90, Math.max(0, Number(sp.ahead ?? 7) || 0));
  const cls = (sp.cls ?? "").trim().slice(0, 80);
  const page = Math.max(1, Number(sp.page) || 1);
  const { data } = await loose(db).rpc("fee_due_list", { p_org: org.id, p_as_of: asOf, p_ahead: ahead, p_class: cls || null, p_limit: PAGE, p_offset: (page - 1) * PAGE });
  const rows = (data ?? []) as Row[];
  const total = Number(rows[0]?.total_rows ?? 0);
  const pages = Math.max(1, Math.ceil(total / PAGE));
  const qs = (p: number) => new URLSearchParams({ asof: asOf, ahead: String(ahead), ...(cls ? { cls } : {}), page: String(p) }).toString();
  const overdueN = rows.filter((r) => r.status === "overdue").length;
  return (
    <div>
      <PageHeader title="Fee reminders" sub={`${total} students overdue or due within ${ahead} days of ${fmtDate(asOf)}. Letters are printed; nothing is sent by email or SMS.`}>
        <Link href={`/fees/defaulters?asof=${asOf}`} className={btnGhost}>Who has not paid by age</Link>
      </PageHeader>
      <form className="mb-3 flex flex-wrap items-center gap-2">
        <input type="date" name="asof" defaultValue={asOf} aria-label="As of" className={`${inputBase} w-auto`} />
        <span className="text-[13px] text-cx-muted">also show what falls due in</span>
        <input name="ahead" defaultValue={ahead} inputMode="numeric" aria-label="Days ahead" className={`${inputBase} w-16`} />
        <span className="text-[13px] text-cx-muted">days</span>
        <input name="cls" defaultValue={cls} placeholder="Class or course" className={`${inputBase} w-40`} />
        <button className={btnGhost}>Show</button>
      </form>
      <form action="/print/fee-reminders" method="get">
        <input type="hidden" name="asof" value={asOf} /><input type="hidden" name="ahead" value={ahead} />
        <Section flush right={rows.length ? <button className={btnPrimary}>Print letters for the ticked students</button> : undefined}>
          {rows.length ? (
            <Table head={[{ label: "" }, { label: "Student" }, { label: "Class" }, { label: "Phone" }, { label: "Late", right: true }, { label: "Due soon", right: true }, { label: "Oldest due" }, { label: "Letters sent" }]}>
              {rows.map((r) => (
                <tr key={r.payer_id}>
                  <td className={td}><input type="checkbox" name="p" value={r.payer_id} defaultChecked={r.status === "overdue"} aria-label={`Print a letter for ${r.name}`} /></td>
                  <td className={td}><Link href={`/fees/payers/${r.payer_id}`} className={linkCls}>{r.name}</Link> <span className="text-cx-faint">{r.admission_no}</span>{r.guardian_name ? <span className="block text-[12px] text-cx-muted">{r.guardian_name}</span> : null}</td>
                  <td className={td}>{r.class_key}{r.section ? ` ${r.section}` : ""}</td><td className={td}>{r.phone}</td>
                  <td className={`${td} text-right font-medium tabular-nums`}>{amt(r.overdue, true)}</td><td className={`${td} text-right tabular-nums`}>{amt(r.due_soon, true)}</td>
                  <td className={td}>{r.oldest_due ? `${fmtDate(r.oldest_due)} (${r.days_overdue} d)` : r.next_due ? `due ${fmtDate(r.next_due)}` : ""}</td>
                  <td className={td}>{r.reminders ? `${r.reminders}, last ${r.last_reminder ? fmtDate(r.last_reminder) : ""}` : "none"}</td>
                </tr>
              ))}
            </Table>
          ) : <Empty>No one is overdue or due soon.</Empty>}
        </Section>
      </form>
      <p className="mt-2 text-[12.5px] text-cx-muted">{overdueN} overdue on this page are ticked. Up to 200 letters print at a time. After printing, press &ldquo;Record as printed&rdquo; on the letters page so the next letter is numbered 2.</p>
      {pages > 1 && (
        <p className="mt-3 flex items-center gap-3 text-[13px] text-cx-muted">
          {page > 1 && <Link href={`/fees/reminders?${qs(page - 1)}`} className={linkCls}>Previous</Link>}Page {page} of {pages}
          {page < pages && <Link href={`/fees/reminders?${qs(page + 1)}`} className={linkCls}>Next</Link>}
        </p>
      )}
    </div>
  );
}
