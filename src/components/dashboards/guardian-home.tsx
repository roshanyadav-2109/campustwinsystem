"use client";
import { useEffect } from "react";
import { useChosenChild, setChosenChild, CHILD_KEY } from "@/lib/chosen-child";
import Link from "@/components/ui/hover-link";
import { cn } from "@/lib/utils";
import { ReceiptButton } from "@/components/fees/fees-downloads";
import type { ReceiptData } from "@/components/fees/shared";

// The parent's home (0252 guardian_home): for the chosen child, fees due with
// Pay now, today's attendance and homework due today or tomorrow. A parent with
// several children switches between them here; the choice is remembered.
export type ChildHome = {
  id: number; name: string; section: string | null; roll: number | null;
  fee_due: number; fee_next: string | null;
  attendance: "present" | "absent" | "late" | null;
  homework: { id: number; title: string; subject: string; due: string; done: boolean }[];
};

const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const day = (iso: string) => { const [, m, d] = iso.split("-").map(Number); return `${String(d).padStart(2, "0")} ${MON[m - 1]}`; };
const rupees = (n: number) => `₹${Math.round(n).toLocaleString("en-IN")}`;

export function GuardianHome({ kids, today, feesOn, healthOn = false, receipts = {}, apaar = {}, apaarLabel = "APAAR ID" }: { kids: ChildHome[]; today: string; feesOn: boolean; healthOn?: boolean; receipts?: Record<number, ReceiptData>; apaar?: Record<number, string | null>; apaarLabel?: string }) {
  // the choice is kept in this browser and follows the parent to the other pages (menu, phone bar, home links)
  const saved = useChosenChild();
  const pick = (v: number) => setChosenChild(v);
  const c = kids.find((k) => k.id === saved) ?? kids[0];
  // nothing chosen yet, or a child who isn't this parent's (another parent used this browser): the child shown here
  // becomes the chosen one, so the menu and links open the same child
  useEffect(() => {
    // read the browser's copy directly: during the first render the stored choice isn't loaded yet
    let stored = 0;
    try { stored = Number(localStorage.getItem(CHILD_KEY)); } catch { /* storage unavailable */ }
    if (kids[0] && !kids.some((k) => k.id === stored)) setChosenChild(kids[0].id);
  }, [kids]);
  if (!c) return null;
  const att = c.attendance;
  const initials = c.name.split(" ").map((w) => w[0]).slice(0, 2).join("").toUpperCase();

  return (
    <section className="mb-6" aria-label="Your child today">
      {kids.length > 1 && (
        <div className="mb-3 flex flex-wrap gap-1.5" role="tablist" aria-label="Choose a child">
          {kids.map((k) => (
            <button key={k.id} type="button" role="tab" aria-selected={k.id === c.id} onClick={() => pick(k.id)}
              className={cn("h-9 rounded-sm border px-3 text-[13px] font-medium transition-colors",
                k.id === c.id ? "border-[#0F6CBD] bg-[#EBF3FC] font-semibold text-[#0F6CBD]" : "border-hair bg-surface text-ink-700 hover:border-[#B4D6FA]")}>
              {k.name.split(" ")[0]}
            </button>
          ))}
        </div>
      )}
      <div className="rounded-md border border-hair bg-surface p-4">
        <div className="flex flex-wrap items-center gap-3">
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-panel text-[15px] font-semibold text-ink-900">{initials}</span>
          <div className="min-w-0 flex-1">
            <div className="truncate text-[16px] font-semibold text-ink-900">{c.name}</div>
            <div className="text-[13px] text-ink-700">{c.section ? `Class ${c.section}` : "—"}{c.roll != null ? ` · Roll ${c.roll}` : ""}</div>
            <div className="text-[12px] text-ink-500">{apaarLabel}: {apaar[c.id] ? apaar[c.id]!.replace(/(\d{4})(?=\d)/g, "$1 ") : "not recorded yet (ask the office)"}</div>
          </div>
          <Link href={`/dashboard/progress?child=${c.id}`} className="text-[13px] font-medium text-[#0F6CBD] hover:underline">Progress</Link>
          {healthOn && <Link href={`/dashboard/health?child=${c.id}`} className="text-[13px] font-medium text-[#0F6CBD] hover:underline">Health</Link>}
        </div>
        <div className="mt-4 grid gap-3 sm:grid-cols-3">
          <div className="rounded-sm border border-hair p-3">
            <div className="text-[12px] font-semibold text-ink-700">Attendance today</div>
            <div className={cn("mt-1 text-[20px] font-semibold", att === "absent" ? "text-down" : att === "present" ? "text-up" : att === "late" ? "text-watch" : "text-ink-500")}>
              {att === "absent" ? "Absent" : att === "present" ? "Present" : att === "late" ? "Late" : "Not marked yet"}
            </div>
            <Link href={`/dashboard/attendance?child=${c.id}`} className="mt-1 inline-block text-[12px] text-[#0F6CBD] hover:underline">See attendance</Link>
          </div>
          {feesOn && (
            <div className="rounded-sm border border-hair p-3">
              <div className="text-[12px] font-semibold text-ink-700">Fees due</div>
              <div className={cn("mt-1 text-[20px] font-semibold tabular", c.fee_due > 0 ? "text-ink-900" : "text-up")}>{c.fee_due > 0 ? rupees(c.fee_due) : "Nothing due"}</div>
              {c.fee_due > 0 && (
                <div className="mt-1 flex items-center justify-between gap-2 text-[12px]">
                  <span className={cn("text-ink-700", c.fee_next && c.fee_next < today && "font-semibold text-down")}>
                    {c.fee_next ? (c.fee_next < today ? `Overdue since ${day(c.fee_next)}` : `Due ${day(c.fee_next)}`) : ""}
                  </span>
                  <Link href={`/dashboard/fees?child=${c.id}`} className="rounded-sm bg-[#0F6CBD] px-2.5 py-1 font-semibold text-white hover:bg-[#115EA3]">Pay now</Link>
                </div>
              )}
              {receipts[c.id] && (
                <div className="mt-2 flex items-center justify-between gap-2 border-t border-hair pt-2 text-[12px] text-ink-700">
                  <span>Last paid {rupees(receipts[c.id].amount)} on {day(receipts[c.id].paidOn)}</span>
                  <ReceiptButton receipt={receipts[c.id]} />
                </div>
              )}
            </div>
          )}
          <div className="rounded-sm border border-hair p-3">
            <div className="text-[12px] font-semibold text-ink-700">Homework due today and tomorrow</div>
            {c.homework.length ? (
              <ul className="mt-1 space-y-0.5 text-[13px]">
                {c.homework.slice(0, 4).map((hw) => (
                  <li key={hw.id} className="flex justify-between gap-2">
                    <span className="min-w-0 truncate">{hw.title} <span className="text-ink-500">· {hw.subject}</span></span>
                    <span className={cn("shrink-0 text-[12px]", hw.done ? "text-up" : "text-ink-700")}>{hw.done ? "Handed in" : hw.due === today ? "Today" : "Tomorrow"}</span>
                  </li>
                ))}
              </ul>
            ) : <p className="mt-1 text-[13px] text-ink-500">Nothing due.</p>}
            <Link href={`/dashboard/homework?child=${c.id}`} className="mt-1 inline-block text-[12px] text-[#0F6CBD] hover:underline">All homework</Link>
          </div>
        </div>
      </div>
    </section>
  );
}
