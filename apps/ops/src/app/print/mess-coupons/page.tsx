/* eslint-disable @next/next/no-img-element -- student photos come from the institution's own storage */
import { notFound } from "next/navigation";
import { messScope, MEALS, mealsText } from "@/lib/mess/data";
import { fmtShort, todayIST } from "@/lib/format";
import { qrSvg } from "@/lib/qr";
import { PrintButton } from "@/lib/purchase/print-button";

export const metadata = { title: "Meal coupons" };

type Coupon = { id: number; student_id: number | null; name: string; admission_no: string | null; roll: string | null; class_label: string | null; photo: string | null;
  room: string | null; on_date: string; meals: number; used_mask: number; void_mask: number; status: string; state: string; token: string; guests: number | null };
const isDay = (s?: string) => !!s && /^\d{4}-\d{2}-\d{2}$/.test(s);
const LIMIT = 1200;

// Coupon sheets to print (A4): per-student cut-outs, or one sheet per day with every student's meal QRs in a row. Each QR holds
// "CTM:" and the coupon's own random code, which only the counter scan can check. Save as PDF from the print dialog.
export default async function PrintCoupons({ searchParams }: { searchParams: Promise<{ m?: string; from?: string; to?: string; hostel?: string; student?: string; coupon?: string; layout?: string }> }) {
  const sp = await searchParams;
  const s = await messScope(sp);
  if (!s.mess || !s.canAct) notFound();
  const today = todayIST();
  const from = isDay(sp.from) ? sp.from! : today;
  const to = isDay(sp.to) && sp.to! >= from ? sp.to! : from;
  const hostel = sp.hostel && /^\d+$/.test(sp.hostel) ? Number(sp.hostel) : null;
  const { data } = await s.ldb.rpc("ops_mess_coupons", { p_mess: s.mess.unit_id, p_from: sp.coupon ? today : from, p_to: sp.coupon ? addWeek(today) : to, p_hostel: hostel, p_q: null });
  let rows = ((data ?? []) as Coupon[]).filter((r) => r.status === "issued" && (r.meals & ~(r.used_mask | r.void_mask)) > 0 && r.state !== "expired");
  if (sp.coupon && /^\d+$/.test(sp.coupon)) rows = rows.filter((r) => r.id === Number(sp.coupon));
  if (sp.student && /^\d+$/.test(sp.student)) rows = rows.filter((r) => r.student_id === Number(sp.student));
  const tooMany = rows.length > LIMIT;
  rows = rows.slice(0, LIMIT);
  const school = s.ctx.school.shortName ?? s.ctx.school.name;
  const layout = sp.layout === "day" ? "day" : "cut";
  const days = [...new Set(rows.map((r) => r.on_date))].sort();
  return (
    <main className="mx-auto max-w-[900px] bg-white p-6 text-[12px] text-black print:max-w-none print:p-0">
      <style>{"@page { size: A4; margin: 10mm; } .pb { break-after: page; } .pb:last-child { break-after: auto; }"}</style>
      <div className="mb-4 flex items-start justify-between gap-4 print:hidden">
        <div>
          <p className="text-[14px] font-semibold">{s.mess.name}: {rows.length} coupons, {fmtShort(from)}{to !== from ? ` to ${fmtShort(to)}` : ""}</p>
          <p className="text-[12.5px] text-neutral-600">Print, or save as PDF from the print dialog. Cancelled, used, void and expired coupons are left out.{tooMany ? ` Only the first ${LIMIT} are here: choose fewer days or one hostel.` : ""}</p>
        </div>
        <PrintButton />
      </div>
      {!rows.length && <p className="text-[13px]">No coupons to print. Make them on the Coupons page first.</p>}
      {layout === "cut" ? (
        <div className="grid grid-cols-3 gap-0">
          {rows.map((r) => (
            <div key={r.id} className="break-inside-avoid border border-dashed border-neutral-500 p-2.5">
              <p className="truncate text-[10px] uppercase tracking-wide">{school} · {s.mess!.name}</p>
              <div className="mt-1.5 flex gap-2">
                {r.photo && /^https:\/\//.test(r.photo) ? <img src={r.photo} alt="" className="h-14 w-11 shrink-0 object-cover" /> : null}
                <div className="min-w-0">
                  <p className="truncate text-[13px] font-semibold">{r.name}{r.guests && r.guests > 1 ? ` (${r.guests})` : ""}</p>
                  <p className="truncate">{r.student_id ? [r.roll ? `Roll ${r.roll}` : r.admission_no, r.class_label].filter(Boolean).join(" · ") : "Guest"}</p>
                  {r.room ? <p className="truncate">{r.room}</p> : null}
                </div>
              </div>
              <div className="mt-1.5 flex items-center gap-2">
                <span className="shrink-0" dangerouslySetInnerHTML={{ __html: qrSvg(`CTM:${r.token}`, 96, "Meal coupon") }} />
                <div>
                  <p className="text-[14px] font-semibold">{fmtShort(r.on_date)}</p>
                  <p className="text-[12.5px]">{mealsText(r.meals & ~r.void_mask)}</p>
                  <p className="mt-1 text-[10px] text-neutral-600">Good on this day only, once per meal.</p>
                </div>
              </div>
            </div>
          ))}
        </div>
      ) : days.map((d) => {
        const people = new Map<string, Coupon[]>();
        for (const r of rows.filter((x) => x.on_date === d)) {
          const k = r.student_id ? `s${r.student_id}` : `c${r.id}`;
          people.set(k, [...(people.get(k) ?? []), r]);
        }
        return (
          <section key={d} className="pb mb-6">
            <header className="mb-2 flex items-end justify-between border-b border-black pb-1">
              <p className="text-[15px] font-semibold">{school} · {s.mess!.name}</p>
              <p className="text-[15px] font-semibold">{fmtShort(d)}</p>
            </header>
            <table className="w-full border-collapse">
              <thead><tr className="text-left"><th className="py-1">Student</th>{MEALS.map(([k, l]) => <th key={k} className="py-1 text-center">{l}</th>)}</tr></thead>
              <tbody>
                {[...people.values()].map((cs) => {
                  const p = cs[0];
                  return (
                    <tr key={p.id} className="break-inside-avoid border-b border-neutral-300 align-middle">
                      <td className="py-1.5 pr-2">
                        <div className="flex items-center gap-2">
                          {p.photo && /^https:\/\//.test(p.photo) ? <img src={p.photo} alt="" className="h-10 w-8 object-cover" /> : null}
                          <div><p className="font-semibold">{p.name}</p><p>{p.student_id ? [p.roll ? `Roll ${p.roll}` : p.admission_no, p.room].filter(Boolean).join(" · ") : "Guest"}</p></div>
                        </div>
                      </td>
                      {MEALS.map(([k, , bit]) => {
                        const c = cs.find((x) => (x.meals & bit) > 0 && (x.void_mask & bit) === 0 && (x.used_mask & bit) === 0);
                        return <td key={k} className="py-1 text-center">{c ? <span dangerouslySetInnerHTML={{ __html: qrSvg(`CTM:${c.token}`, 62, `${k} coupon`) }} /> : <span className="text-neutral-400">-</span>}</td>;
                      })}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </section>
        );
      })}
    </main>
  );
}

function addWeek(day: string): string {
  const d = new Date(day + "T00:00:00Z"); d.setUTCDate(d.getUTCDate() + 7); return d.toISOString().slice(0, 10);
}
