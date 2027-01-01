"use client";
import { useMemo, useState, useTransition } from "react";
import { saveWork } from "@/app/(app)/payroll/actions";
import { csvLine } from "@/lib/csv";
import { parseCsv } from "@/lib/punch-file";
import { rateText, type WorkRow } from "@/lib/work-pay";

export type Typed = { value: string; note: string };
const start = (r: WorkRow): Typed => ({ value: String((r.basis === "varies" ? r.amount : r.qty) ?? ""), note: r.note ?? "" });
const num = (s: string) => Number(s.replace(/[₹,\s]/g, ""));
const bad = (s: string) => s.trim() !== "" && !(num(s) >= 0);
const ID = /^(id|id no\.?|id number|staff id|employee (id|no\.?|number|code)|code)$/i;
const VALUE = /^(this month|days|hours|classes|amount|salary|pay)\b/i;

/** What is typed on the month's sheet, kept in one place for the computer page and the phone page. */
export function useWork(month: string, rows: WorkRow[]) {
  const first = useMemo(() => Object.fromEntries(rows.map((r) => [r.employee_id, start(r)])) as Record<number, Typed>, [rows]);
  const [edits, setEdits] = useState<Record<number, Typed>>({});
  const [message, setMessage] = useState<{ bad?: boolean; text: string } | null>(null);
  const [saving, go] = useTransition();
  const at = (r: WorkRow) => edits[r.employee_id] ?? first[r.employee_id];
  const open = (r: WorkRow) => !r.locked && !r.me;
  const changed = rows.filter((r) => open(r) && (at(r).value.trim() !== first[r.employee_id].value || at(r).note.trim() !== first[r.employee_id].note));
  const set = (r: WorkRow, x: Partial<Typed>) => { setMessage(null); setEdits((e) => ({ ...e, [r.employee_id]: { ...(e[r.employee_id] ?? first[r.employee_id]), ...x } })); };
  const pay = (r: WorkRow): number | null => {
    const v = at(r).value.trim();
    if (bad(v)) return null;
    if (r.basis === "varies") return v === "" ? null : num(v);
    if (v === "") return r.basis === "class" ? null : r.counted_amount;
    return Math.round(num(v) * Number(r.rate ?? 0));
  };
  const wrong = (r: WorkRow) => bad(at(r).value);

  function save() {
    const list = changed;
    if (list.some(wrong)) { setMessage({ bad: true, text: "Use numbers only in the boxes marked red." }); return; }
    go(async () => {
      const res = await saveWork(month, list.map((r) => { const v = at(r).value.trim(), n = v === "" ? null : num(v); return { employee_id: r.employee_id, [r.basis === "varies" ? "amount" : "qty"]: n, note: at(r).note.trim() }; }));
      if (res?.error) { setMessage({ bad: true, text: res.error }); return; }
      // keep what was typed on the screen; it stops counting as a change once the saved figures arrive
      setEdits((e) => ({ ...e, ...Object.fromEntries(list.map((r) => { const v = at(r).value.trim(); return [r.employee_id, { value: v === "" ? "" : String(num(v)), note: at(r).note.trim() }]; })) }));
      setMessage(null);
      window.dispatchEvent(new CustomEvent("eternity:toast", { detail: res?.ok ?? "Saved." }));
    });
  }

  /** The sheet to fill in Excel: everyone on the list, last month beside them, "This month" empty or as typed. */
  function sheet() {
    const lines = [["ID no.", "Name", "Paid", "Last month", "This month"], ...rows.filter(open).map((r) => [r.code, r.name, rateText(r.basis, r.rate), (r.basis === "varies" ? r.last_amount : r.last_qty) ?? "", at(r).value])];
    const url = URL.createObjectURL(new Blob(["\uFEFF" + lines.map(csvLine).join("\r\n")], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url; a.download = `monthly-pay-${month.slice(0, 7)}.csv`; a.click();
    URL.revokeObjectURL(url);
  }

  async function bring(file: File | undefined) {
    if (!file) return;
    try {
      let table: unknown[][];
      if (/\.xlsx$/i.test(file.name)) table = (await (await import("read-excel-file")).default(file)) as unknown[][];
      else if (/\.csv$/i.test(file.name)) table = parseCsv(await file.text());
      else throw new Error("Choose an Excel file (.xlsx) or a CSV file.");
      const cell = (x: unknown) => String(x ?? "").replace(/^\uFEFF/, "").trim();
      const head = (table[0] ?? []).map(cell);
      const idAt = head.findIndex((h) => ID.test(h)), valueAt = head.findIndex((h) => VALUE.test(h));
      if (idAt < 0 || valueAt < 0) throw new Error("The first row needs the headings “ID no.” and “This month”.");
      const byCode = new Map(rows.map((r) => [r.code.trim().toUpperCase(), r]));
      const next: Record<number, Typed> = {}, missed: string[] = [];
      for (const line of table.slice(1)) {
        const code = cell(line[idAt]), v = cell(line[valueAt]);
        if (!code || v === "") continue;
        const r = byCode.get(code.toUpperCase());
        if (!r || !open(r) || bad(v)) { missed.push(code); continue; }
        next[r.employee_id] = { ...at(r), value: String(num(v)) };
      }
      setEdits((e) => ({ ...e, ...next }));
      const n = Object.keys(next).length;
      setMessage({ bad: missed.length > 0 || n === 0, text: `${n ? `${n} filled in. Check, then save.` : "Nothing was filled in."}${missed.length ? ` Not used: ${missed.slice(0, 8).join(", ")}${missed.length > 8 ? " and more" : ""}.` : ""}` });
    } catch (e) { setMessage({ bad: true, text: e instanceof Error ? e.message : "The file could not be read." }); }
  }
  return { at, set, pay, wrong, open, changed, save, saving, message, sheet, bring };
}
