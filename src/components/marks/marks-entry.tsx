"use client";
import { useEffect, useRef, useState, useTransition } from "react";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { BandChip } from "@/components/ui/status";
import { CheckIcon } from "@/components/icons";
import { useT } from "@/i18n/provider";
import { cn } from "@/lib/utils";
import { saveMarks, releaseAssessment, submitMarks } from "@/app/dashboard/marks/actions";

type Row = { id: number; name: string; roll: number | null };
type Entry = { marks: number | null; absent: boolean; exempt?: boolean };
// AB for absent, EX for exempt, as in the Excel marks sheet
const ABSENT = /^(a|ab|abs|absent)$/i;
const EXEMPT = /^(ex|exempt)$/i;

function band(pct: number | null) {
  if (pct == null) return null;
  if (pct >= 91) return "A1"; if (pct >= 81) return "A2"; if (pct >= 71) return "B1"; if (pct >= 61) return "B2";
  if (pct >= 51) return "C1"; if (pct >= 41) return "C2"; if (pct >= 33) return "D"; return "E";
}

export function MarksEntry({
  assessmentId, assessmentName, maxMarks, roster, initial, published, approval = null, approvalNote = null,
}: {
  assessmentId: number;
  assessmentName: string;
  maxMarks: number;
  roster: Row[];
  initial: Record<number, Entry>;
  published: boolean;
  /** schools (0252): marks go to the principal for release; null keeps the direct release (colleges) */
  approval?: "draft" | "submitted" | "returned" | null;
  approvalNote?: string | null;
}) {
  const t = useT();
  const [releasing, startRelease] = useTransition();
  const [relErr, setRelErr] = useState<string | null>(null);
  function toggleRelease() {
    setRelErr(null);
    startRelease(async () => {
      // releasing or sending for approval saves the typed marks first, so nothing typed is lost
      const sending = approval === null ? !published : approval !== "submitted";
      if (sending && dirty) {
        if (bad.length) { setRelErr(badText()); return; }
        const s = await saveMarks({ assessmentId, entries: roster.map((r) => ({ studentId: r.id, ...entries[r.id] })) });
        if (!s.ok) { setRelErr(s.error ?? t("common.error")); return; }
        setDirty(false);
      }
      const r = approval === null ? await releaseAssessment(assessmentId, !published) : await submitMarks(assessmentId, approval !== "submitted");
      if (!r.ok) setRelErr(("error" in r && r.error) || t("common.error"));
    });
  }
  const [entries, setEntries] = useState<Record<number, Entry>>(() => {
    const seed: Record<number, Entry> = {};
    for (const r of roster) seed[r.id] = initial[r.id] ?? { marks: null, absent: false, exempt: false };
    return seed;
  });
  const [pending, start] = useTransition();
  const [saved, setSaved] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [dirty, setDirty] = useState(false);
  // what is shown in each box: a number, AB or EX (kept as typed, so 85 on an 80 paper is flagged, not quietly changed)
  const [typed, setTyped] = useState<Record<number, string>>(() => Object.fromEntries(roster.map((r) => {
    const e = initial[r.id];
    return [r.id, !e ? "" : e.absent ? "AB" : e.exempt ? "EX" : e.marks != null ? String(e.marks) : ""];
  })));
  const boxes = useRef<(HTMLInputElement | null)[]>([]);

  const wrongBox = (raw: string) => {
    const v = raw.trim();
    if (!v || ABSENT.test(v) || EXEMPT.test(v)) return false;
    const n = Number(v);
    return !Number.isFinite(n) || n < 0 || n > maxMarks;
  };
  const bad = roster.filter((r) => wrongBox(typed[r.id] ?? ""));
  const badText = () => `Check ${bad.length === 1 ? "this box" : `these ${bad.length} boxes`}: ${bad.slice(0, 4).map((r) => `${r.name} (${typed[r.id]})`).join(", ")}${bad.length > 4 ? " and more" : ""}. Marks are from 0 to ${maxMarks}; AB is absent, EX is exempt.`;
  const filled = roster.filter((r) => entries[r.id].absent || entries[r.id].exempt || entries[r.id].marks != null).length;

  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ""; };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  // one box's text into the entry
  function setMark(id: number, raw: string) {
    const v = raw.trim();
    setDirty(true);
    setTyped((x) => ({ ...x, [id]: raw }));
    const n = Number(v);
    const entry: Entry = ABSENT.test(v) ? { marks: null, absent: true, exempt: false }
      : EXEMPT.test(v) ? { marks: null, absent: false, exempt: true }
      : { marks: v !== "" && Number.isFinite(n) && n >= 0 && n <= maxMarks ? n : null, absent: false, exempt: false };
    setEntries((e) => ({ ...e, [id]: entry }));
  }
  function toggleAbsent(id: number) {
    setDirty(true);
    setTyped((x) => ({ ...x, [id]: entries[id].absent ? "" : "AB" }));
    setEntries((e) => ({ ...e, [id]: { marks: null, absent: !e[id].absent, exempt: false } }));
  }
  function toggleExempt(id: number) {
    setDirty(true);
    setTyped((x) => ({ ...x, [id]: entries[id].exempt ? "" : "EX" }));
    setEntries((e) => ({ ...e, [id]: { marks: null, absent: false, exempt: !e[id].exempt } }));
  }
  const focusRow = (i: number) => { const el = boxes.current[i]; if (el) { el.focus(); el.select(); } };
  // keyboard: Enter or down goes to the next student, up to the one before; Ctrl+S saves
  function onKey(i: number, ev: React.KeyboardEvent<HTMLInputElement>) {
    if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === "s") { ev.preventDefault(); save(); return; }
    if (ev.key === "Enter" || ev.key === "ArrowDown") { ev.preventDefault(); focusRow(i + 1); }
    else if (ev.key === "ArrowUp") { ev.preventDefault(); focusRow(i - 1); }
  }
  // paste a column (from Excel or a sheet): fills this box and the ones below it
  function onPaste(i: number, ev: React.ClipboardEvent<HTMLInputElement>) {
    const cells = ev.clipboardData.getData("text").replace(/\r/g, "").split("\n").map((l) => l.split("\t")[0]);
    while (cells.length && cells[cells.length - 1].trim() === "") cells.pop();
    if (cells.length < 2) return; // one value: the box takes it as usual
    ev.preventDefault();
    cells.forEach((c, k) => { const r = roster[i + k]; if (r && c.trim() !== "") setMark(r.id, c.trim()); });
    focusRow(Math.min(i + cells.length, roster.length - 1));
  }

  function save() {
    setSaved(false); setErr(null);
    if (bad.length) { setErr(badText()); return; }
    start(async () => {
      const res = await saveMarks({ assessmentId, entries: roster.map((r) => ({ studentId: r.id, ...entries[r.id] })) });
      if (res.ok) { setSaved(true); setDirty(false); setTimeout(() => setSaved(false), 2500); }
      else setErr(res.error ?? t("common.error"));
    });
  }

  return (
    <Card>
      <CardHeader eyebrow={t("marks.enter")} title={`${assessmentName} · ${t("marks.maxMarks", { max: maxMarks })}`}
        action={
          approval === null ? (
            <div className="flex items-center gap-3">
              <span className={cn("text-[13px]", published ? "text-up" : "text-down")}>{published ? t("marks.released") : t("marks.draft")}</span>
              <Button size="sm" variant={published ? "ghost" : "primary"} disabled={releasing} onClick={toggleRelease}>
                {releasing ? t("common.saving") : published ? t("marks.unpublish") : t("marks.release")}
              </Button>
            </div>
          ) : published ? (
            <span className="text-[13px] font-medium text-up">Released by the principal</span>
          ) : (
            <div className="flex flex-wrap items-center justify-end gap-3">
              <span className={cn("text-[13px]", approval === "submitted" ? "text-watch" : approval === "returned" ? "text-down" : "text-ink-700")}>
                {approval === "submitted" ? "Waiting for the principal" : approval === "returned" ? "Returned by the principal" : t("marks.draft")}
              </span>
              <Button size="sm" variant={approval === "submitted" ? "ghost" : "primary"} disabled={releasing} onClick={toggleRelease}>
                {releasing ? t("common.saving") : approval === "submitted" ? "Take back" : "Send for approval"}
              </Button>
            </div>
          )
        } />
      <CardBody className="pt-2">
        {approval === "returned" && approvalNote && !published && (
          <p className="mb-2 rounded-sm border border-down/30 bg-down-soft px-3 py-2 text-[13px] text-ink-900"><b className="font-semibold">Principal&apos;s note: </b>{approvalNote}</p>
        )}
        {relErr && <p className="mb-2 text-[13px] font-medium text-down" role="alert">{relErr}</p>}
        <p className="mb-1 text-[12px] text-ink-500">Enter goes to the next student. Type AB for absent or EX for exempt. You can paste a column of marks from Excel.</p>
        <ul className="divide-y divide-hair">
          {roster.map((r, i) => {
            const e = entries[r.id];
            const wrong = wrongBox(typed[r.id] ?? "");
            const pct = e.marks == null ? null : Math.round((e.marks / maxMarks) * 100);
            return (
              <li key={r.id} className="flex items-center gap-3 py-2">
                <span className="flex h-6 w-6 items-center justify-center rounded-full bg-panel text-[11px] font-semibold text-ink-700 tabular">{r.roll ?? "–"}</span>
                <span className="flex-1 truncate text-[14px] text-ink-900">{r.name}</span>
                <BandChip band={band(pct)} />
                <input
                  ref={(el) => { boxes.current[i] = el; }}
                  type="text" inputMode="decimal" autoComplete="off" enterKeyHint="next"
                  aria-label={`Marks for ${r.name}`} aria-invalid={wrong || undefined}
                  value={typed[r.id] ?? ""}
                  onFocus={(ev) => ev.currentTarget.select()}
                  onBlur={() => { const v = (typed[r.id] ?? "").trim(); if (ABSENT.test(v) || EXEMPT.test(v)) setTyped((x) => ({ ...x, [r.id]: ABSENT.test(v) ? "AB" : "EX" })); }}
                  onChange={(ev) => setMark(r.id, ev.target.value)}
                  onKeyDown={(ev) => onKey(i, ev)}
                  onPaste={(ev) => onPaste(i, ev)}
                  className={cn("h-10 w-20 rounded-sm border bg-surface px-2 text-right text-[16px] tabular focus-visible:outline-none focus-visible:ring-2 sm:h-9 sm:text-[14px]",
                    wrong ? "border-down text-down focus-visible:ring-down/30" : "border-hair focus-visible:border-[#0F6CBD] focus-visible:ring-[#0F6CBD]/30",
                    (e.absent || e.exempt) && "bg-panel text-ink-500")}
                  placeholder={String(maxMarks)}
                />
                <button onClick={() => toggleAbsent(r.id)} aria-pressed={e.absent}
                  className={cn("h-8 rounded-sm px-2 text-[12px] font-semibold", e.absent ? "bg-down text-white" : "bg-panel text-ink-500 hover:bg-[#0F6CBD]/[0.05]")}>
                  {t("marks.absent")}
                </button>
                <button onClick={() => toggleExempt(r.id)} aria-pressed={!!e.exempt} title="Exempt: not counted (for example medical)"
                  className={cn("h-8 rounded-sm px-2 text-[12px] font-semibold", e.exempt ? "bg-ink-900 text-white" : "bg-panel text-ink-500 hover:bg-[#0F6CBD]/[0.05]")}>
                  Exempt
                </button>
              </li>
            );
          })}
        </ul>
        <div className="sticky bottom-[calc(56px+env(safe-area-inset-bottom))] z-10 -mx-4 mt-4 flex flex-wrap items-center gap-3 border-t border-hair bg-surface px-4 py-3 sm:static sm:mx-0 sm:border-t-0 sm:bg-transparent sm:px-0 sm:py-0">
          <Button onClick={save} disabled={pending}><CheckIcon size={16} />{pending ? t("common.saving") : t("marks.saveMarks")}</Button>
          <span className="text-[13px] tabular text-ink-700" aria-live="polite">{filled} of {roster.length} entered{dirty && <span className="ml-2 font-medium text-watch">Not saved yet</span>}</span>
          {saved && <span role="status" className="text-[13px] font-medium text-up">{t("common.saved")}</span>}
          {err && <span role="alert" className="text-[13px] font-medium text-down">{err}</span>}
        </div>
      </CardBody>
    </Card>
  );
}
