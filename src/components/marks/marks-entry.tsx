"use client";
import { useRef, useState, useTransition } from "react";
import { UnsavedGuard } from "@/components/marks/unsaved-guard";
import { Btn, BtnRow, Card, Chip, Columns, Info, Metric, Note, PageHead, Part, Parts, RowBlock, Track } from "@/ui/parts";
import { useT } from "@/i18n/provider";
import { cn } from "@/lib/utils";
import { saveMarks, releaseAssessment, submitMarks } from "@/app/dashboard/marks/actions";

type Row = { id: number; name: string; roll: number | null; photo?: string | null };
type Entry = { marks: number | null; absent: boolean; exempt?: boolean };
// AB for absent, EX for exempt, as in the Excel marks sheet
const ABSENT = /^(a|ab|abs|absent)$/i;
const EXEMPT = /^(ex|exempt)$/i;

function band(pct: number | null) {
  if (pct == null) return null;
  if (pct >= 91) return "A1"; if (pct >= 81) return "A2"; if (pct >= 71) return "B1"; if (pct >= 61) return "B2";
  if (pct >= 51) return "C1"; if (pct >= 41) return "C2"; if (pct >= 33) return "D"; return "E";
}
// band quality as a chip tone: top bands good, the two lowest bad
const bandTone = (b: string) => (b.startsWith("A") ? "ok" : b === "D" || b === "E" ? "bad" : "neutral") as "ok" | "bad" | "neutral";
const BANDS = ["A1", "A2", "B1", "B2", "C1", "C2", "D", "E"] as const;
const fmt = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1));

export function MarksEntry({
  assessmentId, assessmentName, maxMarks, roster, initial, published, approval = null, approvalNote = null, tools, side,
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
  /** buttons for the title row, left of Release (New exam) */
  tools?: React.ReactNode;
  /** the narrow card beside the list (Excel sheet) */
  side?: React.ReactNode;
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
  const badText = () => `Check ${bad.slice(0, 4).map((r) => `${r.name} (${typed[r.id]})`).join(", ")}${bad.length > 4 ? " and more" : ""}: 0 to ${maxMarks}, AB or EX.`;
  const filled = roster.filter((r) => entries[r.id].absent || entries[r.id].exempt || entries[r.id].marks != null).length;

  // summary figures, live as marks are typed
  const scores = roster.map((r) => entries[r.id].marks).filter((m): m is number => m != null);
  const avg = scores.length ? scores.reduce((a, b) => a + b, 0) / scores.length : null;
  const hi = scores.length ? Math.max(...scores) : null;
  const lo = scores.length ? Math.min(...scores) : null;
  const pctOf = (m: number) => Math.round((m / maxMarks) * 100);
  // students per band (A1 to E) and per tenth of the paper (0-9% to 90-100%), for the two charts
  const bands = BANDS.map((b) => ({ key: b, label: b, value: scores.filter((m) => band(pctOf(m)) === b).length }));
  const topBand = bands.reduce((a, b) => (b.value > a.value ? b : a), bands[0]);
  const spread = Array.from({ length: 10 }, (_, i) => {
    const n = scores.filter((m) => Math.min(9, Math.floor(((m / maxMarks) * 100) / 10)) === i).length;
    return { key: String(i), label: `${i * 10}%`, value: n, tip: `${i * 10} to ${i === 9 ? 100 : i * 10 + 9}%: ${n}` };
  });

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

  // state chip and the one release action for the title row
  const state: { chip: React.ReactNode; action: React.ReactNode } = approval === null ? {
    chip: published ? <Chip tone="ok" title={t("marks.released")}>Released</Chip> : <Chip title={t("marks.draft")}>Draft</Chip>,
    action: <Btn disabled={releasing} onClick={toggleRelease}>{releasing ? t("common.saving") : published ? t("marks.unpublish") : "Release"}</Btn>,
  } : published ? {
    chip: <Chip tone="ok" title="Released by the principal">Released</Chip>, action: null,
  } : {
    chip: approval === "submitted" ? <Chip tone="link" title="Waiting for the principal">With principal</Chip>
      : approval === "returned" ? <Chip tone="bad" title="Returned by the principal">Returned</Chip> : <Chip>Draft</Chip>,
    action: <Btn disabled={releasing} onClick={toggleRelease}>{releasing ? t("common.saving") : approval === "submitted" ? "Take back" : "Send for approval"}</Btn>,
  };

  return (
    <div className="flex flex-col gap-5">
      <UnsavedGuard dirty={dirty} what="marks" />
      <PageHead title={assessmentName} sub={<span className="inline-flex items-center gap-2 self-center">{state.chip}<span className="tabular-nums">Out of {maxMarks}</span></span>}>
        <BtnRow>{tools}{state.action}</BtnRow>
      </PageHead>
      {relErr && <Note ok={false}>{relErr}</Note>}

      <Card>
        <div className="ct-metrics gap-y-4 [&>*]:min-w-[132px] [&>*]:flex-1">
          <Metric label="Entered" value={`${filled}/${roster.length}`} zero={!filled}
            note={<Track done={filled} total={roster.length} className="mt-1 w-full max-w-[160px]" />} />
          <Metric label="Average" value={avg == null ? "—" : fmt(avg)} zero={avg == null} note={avg == null ? undefined : `${pctOf(avg)}%`} />
          <Metric label="Highest" value={hi == null ? "—" : fmt(hi)} zero={hi == null} />
          <Metric label="Lowest" value={lo == null ? "—" : fmt(lo)} zero={lo == null} />
        </div>
      </Card>

      {scores.length > 0 && (
        <Card flush>
          <Parts cols={2}>
            <Part title="Bands">
              <Columns label="Students by band" items={bands} highlight={topBand.value ? topBand.key : undefined} values height={120} />
            </Part>
            <Part title="Score spread">
              <Columns label="Students by score, in tenths of the paper (%)" items={spread} values height={120} color="var(--ct-c3)" />
            </Part>
          </Parts>
        </Card>
      )}

      <div className="grid items-start gap-4 lg:grid-cols-12">
        <div className="min-w-0 lg:col-span-8">
          <Card title="Students" count={roster.length} flush
            right={<Info text="Enter or down: next student. Up: the one before. AB absent, EX exempt. Paste a column from Excel. Ctrl+S saves." />}>
            {approval === "returned" && approvalNote && !published && (
              <div className="flex items-start gap-3 px-5 pt-4"><Chip tone="bad">Principal&apos;s note</Chip><p className="min-w-0 text-[14px]">{approvalNote}</p></div>
            )}
            <div>
              {roster.map((r, i) => {
                const e = entries[r.id];
                const wrong = wrongBox(typed[r.id] ?? "");
                const pct = e.marks == null ? null : pctOf(e.marks);
                const b = band(pct);
                return (
                  <RowBlock key={r.id} name={r.name} photo={r.photo} lead={r.roll ?? "–"}
                    chips={b ? <Chip tone={bandTone(b)}>{b}</Chip> : null}
                    aside={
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
                        className={cn("ct-input w-[72px] text-right text-[16px] font-semibold tabular-nums",
                          wrong && "border-[var(--ct-bad)] text-[var(--ct-bad)]",
                          (e.absent || e.exempt) && "bg-[var(--ct-paper)] text-[var(--ct-muted)]")}
                        placeholder={String(maxMarks)}
                      />
                    }
                    actions={
                      <span className="ct-seg">
                        <button type="button" onClick={() => toggleAbsent(r.id)} aria-pressed={e.absent} aria-label={`${t("marks.absent")}: ${r.name}`} title={t("marks.absent")}
                          className="text-[12px] font-semibold">AB</button>
                        <button type="button" onClick={() => toggleExempt(r.id)} aria-pressed={!!e.exempt} aria-label={`Exempt: ${r.name}`} title="Exempt: not counted (for example medical)"
                          className="text-[12px] font-semibold">EX</button>
                      </span>
                    } />
                );
              })}
            </div>
            <div className="sticky bottom-0 z-10 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-b-[8px] bg-white px-5 py-3 shadow-[inset_0_1px_0_var(--ct-line)]">
              <span className="text-[14px] tabular-nums" aria-live="polite">{filled}/{roster.length} entered</span>
              {dirty && <Chip tone="link">Not saved</Chip>}
              {saved && <Note ok>{t("common.saved")}</Note>}
              {err && <Note ok={false}>{err}</Note>}
              <BtnRow className="ml-auto">
                <Btn kind="primary" icon="check" onClick={save} disabled={pending}>{pending ? t("common.saving") : t("marks.saveMarks")}</Btn>
              </BtnRow>
            </div>
          </Card>
        </div>
        {side && <div className="flex min-w-0 lg:col-span-4">{side}</div>}
      </div>
    </div>
  );
}
