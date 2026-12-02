"use client";
import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { CheckIcon } from "@/components/icons";
import { cn } from "@/lib/utils";
import { saveMarks } from "@/app/dashboard/marks/actions";
import { UnsavedGuard } from "@/components/marks/unsaved-guard";

type Row = { id: number; name: string; roll: number | null };
type Col = { id: number; name: string; max: number; date: string; status: string | null };
type Entry = { marks: number | null; absent: boolean; exempt?: boolean };
const ABSENT = /^(a|ab|abs|absent)$/i;
const EXEMPT = /^(ex|exempt)$/i;
const shown = (e: Entry | undefined) => (!e ? "" : e.absent ? "AB" : e.exempt ? "EX" : e.marks != null ? String(e.marks) : "");

// Every exam of one subject as a column, the class down the side: type across and down like a spreadsheet.
// Saves only the boxes that changed, through the same save as the one-exam view.
export function MarksGrid({ cols, roster, initial }: { cols: Col[]; roster: Row[]; initial: Record<number, Record<number, Entry>> }) {
  const router = useRouter();
  const start0 = () => Object.fromEntries(cols.map((c) => [c.id, Object.fromEntries(roster.map((r) => [r.id, shown(initial[c.id]?.[r.id])]))]));
  const [typed, setTyped] = useState<Record<number, Record<number, string>>>(start0);
  const [base, setBase] = useState(start0);
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const cells = useRef<Record<string, HTMLInputElement | null>>({});

  const wrong = (c: Col, raw: string) => {
    const v = raw.trim();
    if (!v || ABSENT.test(v) || EXEMPT.test(v)) return false;
    const n = Number(v);
    return !Number.isFinite(n) || n < 0 || n > c.max;
  };
  const changed = cols.flatMap((c) => roster.filter((r) => (typed[c.id][r.id] ?? "") !== (base[c.id][r.id] ?? "")).map((r) => ({ c, r })));
  const bad = changed.filter(({ c, r }) => wrong(c, typed[c.id][r.id]));

  const set = (cid: number, rid: number, v: string) => setTyped((t) => ({ ...t, [cid]: { ...t[cid], [rid]: v } }));
  const focus = (ri: number, ci: number) => { const el = cells.current[`${ri}:${ci}`]; if (el) { el.focus(); el.select(); } };
  function onKey(ri: number, ci: number, ev: React.KeyboardEvent<HTMLInputElement>) {
    if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === "s") { ev.preventDefault(); save(); return; }
    if (ev.key === "Enter" || ev.key === "ArrowDown") { ev.preventDefault(); focus(ri + 1, ci); }
    else if (ev.key === "ArrowUp") { ev.preventDefault(); focus(ri - 1, ci); }
    else if (ev.key === "ArrowRight" && ev.currentTarget.selectionStart === ev.currentTarget.value.length) { ev.preventDefault(); focus(ri, ci + 1); }
    else if (ev.key === "ArrowLeft" && ev.currentTarget.selectionStart === 0 && ev.currentTarget.selectionEnd === 0) { ev.preventDefault(); focus(ri, ci - 1); }
  }
  // paste a block from Excel: rows go down, columns go across
  function onPaste(ri: number, ci: number, ev: React.ClipboardEvent<HTMLInputElement>) {
    const lines = ev.clipboardData.getData("text").replace(/\r/g, "").split("\n");
    while (lines.length && lines[lines.length - 1].trim() === "") lines.pop();
    const grid = lines.map((l) => l.split("\t"));
    if (grid.length < 2 && (grid[0]?.length ?? 0) < 2) return;
    ev.preventDefault();
    setTyped((t) => {
      const next = { ...t };
      grid.forEach((line, dr) => line.forEach((v, dc) => {
        const r = roster[ri + dr], c = cols[ci + dc];
        if (!r || !c || v.trim() === "") return;
        next[c.id] = { ...next[c.id], [r.id]: v.trim() };
      }));
      return next;
    });
  }
  const norm = (cid: number, rid: number) => { const v = (typed[cid][rid] ?? "").trim(); if (ABSENT.test(v)) set(cid, rid, "AB"); else if (EXEMPT.test(v)) set(cid, rid, "EX"); };

  function save() {
    setMsg(null);
    if (bad.length) { setMsg({ ok: false, text: `Check ${bad.slice(0, 4).map(({ c, r }) => `${r.name}, ${c.name} (${typed[c.id][r.id]})`).join("; ")}${bad.length > 4 ? " and more" : ""}. Marks are from 0 to the exam's maximum; AB is absent, EX is exempt.` }); return; }
    if (!changed.length) { setMsg({ ok: true, text: "Nothing changed." }); return; }
    start(async () => {
      const byCol = new Map<number, { c: Col; rows: Row[] }>();
      for (const x of changed) byCol.set(x.c.id, { c: x.c, rows: [...(byCol.get(x.c.id)?.rows ?? []), x.r] });
      const fails: string[] = [];
      let n = 0;
      const nowBase = { ...base };
      for (const { c, rows } of byCol.values()) {
        const entries = rows.map((r) => {
          const v = (typed[c.id][r.id] ?? "").trim();
          return { studentId: r.id, marks: !v || ABSENT.test(v) || EXEMPT.test(v) ? null : Number(v), absent: ABSENT.test(v), exempt: EXEMPT.test(v) };
        });
        const res = await saveMarks({ assessmentId: c.id, entries });
        if (res.ok) { n += rows.length; nowBase[c.id] = { ...nowBase[c.id], ...Object.fromEntries(rows.map((r) => [r.id, typed[c.id][r.id] ?? ""])) }; }
        else fails.push(`${c.name}: ${res.error ?? "not saved"}`);
      }
      setBase(nowBase);
      setMsg({ ok: !fails.length, text: `${n} marks saved.${fails.length ? ` Not saved: ${fails.join(" ")}` : ""}` });
      router.refresh();
    });
  }

  return (
    <Card>
      <CardHeader eyebrow="All exams" title="Type across and down" action={<span className="text-[12px] text-ink-500">Enter goes down, Tab goes across. Paste a block from Excel. AB absent, EX exempt.</span>} />
      <CardBody className="pt-2">
        <UnsavedGuard dirty={changed.length > 0 && !pending} what="marks" />
        <div className="overflow-x-auto">
          <table className="text-[13px]">
            <thead>
              <tr className="text-left text-ink-500">
                <th className="sticky left-0 z-[1] bg-surface px-2 py-1.5 font-medium">Student</th>
                {cols.map((c) => (
                  <th key={c.id} className="px-1 py-1.5 text-right font-medium">
                    <div className="whitespace-nowrap text-ink-900">{c.name}</div>
                    <div className="whitespace-nowrap text-[11px]">of {c.max}{c.status ? ` · ${c.status}` : ""}</div>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {roster.map((r, ri) => (
                <tr key={r.id} className="border-t border-hair">
                  <td className="sticky left-0 z-[1] max-w-[180px] truncate bg-surface px-2 py-1 text-ink-900"><span className="mr-1.5 tabular text-ink-500">{r.roll ?? ""}</span>{r.name}</td>
                  {cols.map((c, ci) => {
                    const v = typed[c.id][r.id] ?? "";
                    const isWrong = wrong(c, v);
                    const isChanged = v !== (base[c.id][r.id] ?? "");
                    return (
                      <td key={c.id} className="px-1 py-1">
                        <input ref={(el) => { cells.current[`${ri}:${ci}`] = el; }} value={v}
                          aria-label={`${r.name}, ${c.name}`} aria-invalid={isWrong || undefined}
                          type="text" inputMode="decimal" autoComplete="off" enterKeyHint="next"
                          onFocus={(e) => e.currentTarget.select()} onBlur={() => norm(c.id, r.id)}
                          onChange={(e) => set(c.id, r.id, e.target.value)} onKeyDown={(e) => onKey(ri, ci, e)} onPaste={(e) => onPaste(ri, ci, e)}
                          className={cn("h-9 w-16 rounded-sm border px-1.5 text-right text-[14px] tabular focus-visible:outline-none focus-visible:ring-2 disabled:bg-panel disabled:text-ink-500",
                            isWrong ? "border-down text-down focus-visible:ring-down/30" : "border-hair focus-visible:border-[#0F6CBD] focus-visible:ring-[#0F6CBD]/30",
                            isChanged && !isWrong && "bg-[#FFF8E6]")} />
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="sticky bottom-0 z-10 -mx-4 mt-4 flex flex-wrap items-center gap-3 border-t border-hair bg-surface px-4 py-3 sm:static sm:mx-0 sm:border-t-0 sm:bg-transparent sm:px-0 sm:py-0">
          <Button onClick={save} disabled={pending}><CheckIcon size={16} />{pending ? "Saving…" : changed.length ? `Save ${changed.length} ${changed.length === 1 ? "mark" : "marks"}` : "Save marks"}</Button>
          {msg && <span role={msg.ok ? "status" : "alert"} className={`text-[13px] font-medium ${msg.ok ? "text-up" : "text-down"}`}>{msg.text}</span>}
        </div>
      </CardBody>
    </Card>
  );
}
