"use client";
import { useRef, useState, useTransition } from "react";
import { UnsavedGuard } from "@/components/marks/unsaved-guard";
import { Btn, Chip, Columns, Empty, Face, faceKind, PageHead } from "@/ui/parts";
import { FactsRow, Icon, Insight, InsightRow, MarkCell, StateButton } from "@/ui/kit";
import { FullWidth } from "@/ui/full-width";
import { BlockTicks } from "@/ui/block-ticks";
import { MarkStateWord } from "@/components/marks/marks-list";
import { markState } from "@/components/marks/state";
import tb from "@/components/teacher/teacher.module.css";
import { useT } from "@/i18n/provider";
import { saveMarks, releaseAssessment, submitMarks } from "@/app/dashboard/marks/actions";

type Row = { id: number; name: string; roll: number | null; photo?: string | null; gender?: string | null };
type Entry = { marks: number | null; absent: boolean; exempt?: boolean };
// AB for absent, EX for exempt, as in the Excel marks sheet
const ABSENT = /^(a|ab|abs|absent)$/i;
const EXEMPT = /^(ex|exempt)$/i;

function band(pct: number | null) {
  if (pct == null) return null;
  if (pct >= 91) return "A1"; if (pct >= 81) return "A2"; if (pct >= 71) return "B1"; if (pct >= 61) return "B2";
  if (pct >= 51) return "C1"; if (pct >= 41) return "C2"; if (pct >= 33) return "D"; return "E";
}
const BANDS = ["A1", "A2", "B1", "B2", "C1", "C2", "D", "E"] as const;
const fmt = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1));

export function MarksEntry({
  assessmentId, assessmentName, maxMarks, roster, initial, published, approval = null, approvalNote = null, about, back, sheet, filters, higherEd = false,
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
  /** what the whole sheet shares: subject, class, date */
  about: [label: string, value: React.ReactNode][];
  /** the list this exam was opened from, with its filters */
  back: string;
  /** the Excel sheet button, left of the main step */
  sheet?: React.ReactNode;
  filters?: React.ReactNode; // the other exams of the class and subject
  higherEd?: boolean;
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
        setBase(typed);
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
  // what is shown in each box: a number, AB or EX (kept as typed, so 85 on an 80 paper is flagged, not quietly changed)
  const [typed, setTyped] = useState<Record<number, string>>(() => Object.fromEntries(roster.map((r) => {
    const e = initial[r.id];
    return [r.id, !e ? "" : e.absent ? "AB" : e.exempt ? "EX" : e.marks != null ? String(e.marks) : ""];
  })));
  // what is saved, to know (and show in bold) what is not, and to go back to it
  const [base, setBase] = useState(typed);
  const changes = roster.filter((r) => (typed[r.id] ?? "") !== (base[r.id] ?? "")).length;
  const dirty = changes > 0;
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
  const pctOf = (m: number) => Math.round((m / maxMarks) * 100);
  // girls or boys, ticked under the grades: both graphs are drawn for them (the sheet itself keeps every student)
  const [genders, setGenders] = useState<string[]>([]);
  const kinds = [{ key: "female", label: higherEd ? "Female" : "Girls" }, { key: "male", label: higherEd ? "Male" : "Boys" }].filter((k) => roster.some((r) => faceKind(r.gender) === k.key));
  const graphed = genders.length ? roster.filter((r) => genders.includes(faceKind(r.gender))).map((r) => entries[r.id].marks).filter((m): m is number => m != null) : scores;
  // students per band (A1 to E) and per tenth of the paper (0-9% to 90-100%), for the two charts
  const bands = BANDS.map((b) => ({ key: b, label: b, value: graphed.filter((m) => band(pctOf(m)) === b).length }));
  const spread = Array.from({ length: 10 }, (_, i) => {
    const n = graphed.filter((m) => Math.min(9, Math.floor(((m / maxMarks) * 100) / 10)) === i).length;
    return { key: String(i), label: `${i * 10}%`, value: n, tip: `${i * 10} to ${i === 9 ? 100 : i * 10 + 9}%: ${n}` };
  });

  // one box's text into the entry
  function setMark(id: number, raw: string) {
    setErr(null);
    setTyped((x) => ({ ...x, [id]: raw }));
    setEntries((e) => ({ ...e, [id]: entryOf(raw) }));
  }
  const entryOf = (raw: string): Entry => {
    const v = raw.trim(), n = Number(v);
    return ABSENT.test(v) ? { marks: null, absent: true, exempt: false }
      : EXEMPT.test(v) ? { marks: null, absent: false, exempt: true }
      : { marks: v !== "" && Number.isFinite(n) && n >= 0 && n <= maxMarks ? n : null, absent: false, exempt: false };
  };
  function undo() {
    setTyped(base); setErr(null);
    setEntries(Object.fromEntries(roster.map((r) => [r.id, entryOf(base[r.id] ?? "")])));
  }
  function toggleAbsent(id: number) {
    setTyped((x) => ({ ...x, [id]: entries[id].absent ? "" : "AB" }));
    setEntries((e) => ({ ...e, [id]: { marks: null, absent: !e[id].absent, exempt: false } }));
  }
  function toggleExempt(id: number) {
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
    const sent = typed;
    start(async () => {
      const res = await saveMarks({ assessmentId, entries: roster.map((r) => ({ studentId: r.id, ...entries[r.id] })) });
      if (res.ok) { setSaved(true); setBase(sent); setTimeout(() => setSaved(false), 2500); }
      else setErr(res.error ?? t("common.error"));
    });
  }

  // the one step after the marks are in: schools send them to the principal, colleges and universities release them
  const state = markState(published, approval);
  const step = approval === null
    ? { label: published ? t("marks.unpublish") : "Release", main: !published }
    : published ? null : { label: approval === "submitted" ? "Take back" : "Send for approval", main: approval !== "submitted" };

  return (
    <div>
      <FullWidth />
      <UnsavedGuard dirty={dirty} what="marks" />
      <PageHead title={assessmentName} back={{ href: back, label: t("marks.title") }}>
        {sheet}
        {step && <Btn kind={step.main ? "primary" : "secondary"} disabled={releasing} onClick={toggleRelease}>{releasing ? t("common.saving") : step.label}</Btn>}
      </PageHead>
      {filters}
      <FactsRow facts={[...about, ["Out of", maxMarks], ["Marks entered", `${filled}/${roster.length}`], ["Average", avg == null ? null : fmt(avg)], ["Status", <MarkStateWord key="s" state={state} />]]} />
      {relErr && <p role="alert" className="kc-warn mb-5"><Icon name="warning-circle" size={18} />{relErr}</p>}
      {approval === "returned" && approvalNote && !published && <p className="kc-warn mb-5"><Icon name="warning-circle" size={18} />Principal&apos;s note: {approvalNote}</p>}

      {roster.length === 0 ? <Empty art="no-students" icon="students" title="No students yet" /> : (
        <table className={`kc-stick w-full text-left ${tb.table}`}>
          <thead>
            <tr>
              <th className="w-px whitespace-nowrap text-center max-lg:hidden">Roll</th>
              <th>Student</th>
              <th className="text-center lg:w-[190px]">Marks<span className="max-lg:hidden"> /{maxMarks}</span></th>
              <th className="text-center lg:w-[170px]"><span className="max-lg:sr-only">Absent, exempt</span></th>
              <th className="text-center max-lg:hidden lg:w-[130px]">Grade</th>
            </tr>
          </thead>
          <tbody>
            {roster.map((r, i) => {
              const e = entries[r.id];
              const wrong = wrongBox(typed[r.id] ?? "");
              const b = band(e.marks == null ? null : pctOf(e.marks));
              const low = b === "D" || b === "E";
              return (
                <tr key={r.id}>
                  <td className="whitespace-nowrap text-center tabular-nums max-lg:hidden">{r.roll ?? ""}</td>
                  <th scope="row" className="font-normal">
                    <span className="flex min-w-0 items-center gap-3">
                      <span className="max-lg:hidden"><Face name={r.name} photo={r.photo} gender={r.gender} official={false} size={28} /></span>
                      <span className="min-w-0">{r.name}<span className="block text-[12px] tabular-nums lg:hidden">{[r.roll && `Roll ${r.roll}`, b && `Grade ${b}`].filter(Boolean).join(", ")}</span></span>
                    </span>
                  </th>
                  <td className="kc-mkc">
                    <MarkCell
                      ref={(el) => { boxes.current[i] = el; }}
                      label={`Marks for ${r.name}`} problem={wrong ? `0 to ${maxMarks}, AB or EX` : null}
                      changed={(typed[r.id] ?? "") !== (base[r.id] ?? "")} hint="AB absent, EX exempt" enterKeyHint="next"
                      value={typed[r.id] ?? ""}
                      onFocus={(ev) => ev.currentTarget.select()}
                      onBlur={() => { const v = (typed[r.id] ?? "").trim(); if (ABSENT.test(v) || EXEMPT.test(v)) setTyped((x) => ({ ...x, [r.id]: ABSENT.test(v) ? "AB" : "EX" })); }}
                      onChange={(ev) => setMark(r.id, ev.target.value)}
                      onKeyDown={(ev) => onKey(i, ev)}
                      onPaste={(ev) => onPaste(i, ev)}
                    />
                  </td>
                  <td className="whitespace-nowrap text-center">
                    <span className="ct-seg">
                      <button type="button" onClick={() => toggleAbsent(r.id)} aria-pressed={e.absent} aria-label={`${t("marks.absent")}: ${r.name}`} title={t("marks.absent")}>AB</button>
                      <button type="button" onClick={() => toggleExempt(r.id)} aria-pressed={!!e.exempt} aria-label={`Exempt: ${r.name}`} title="Exempt: not counted (for example medical)">EX</button>
                    </span>
                  </td>
                  <td className="text-center max-lg:hidden">{b && (low ? <Chip tone="bad">{b}</Chip> : b)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}

      {(dirty || pending || saved || err) && (
        <div className={`kc-save ${tb.save}`} role="region" aria-label="Save marks">
          <p aria-live="polite" className={err || bad.length ? "kc-warn" : undefined}>
            {err || bad.length ? <><Icon name="warning-circle" size={18} />{err ?? `${bad.length} ${bad.length === 1 ? "mark is" : "marks are"} not possible`}</>
              : dirty ? <><b className="font-semibold">{changes}</b> {changes === 1 ? "change" : "changes"} not saved</> : null}
          </p>
          {dirty && <Btn kind="quiet" onClick={undo} disabled={pending}>Undo changes</Btn>}
          <StateButton state={pending ? "working" : saved && !dirty ? "done" : "ready"} ready={t("marks.saveMarks")} working={t("common.saving")} done={t("common.saved")} onClick={save} />
        </div>
      )}

      {scores.length > 0 && (
        <InsightRow className="mt-9">
          <Insight title="Grades">
            <Columns label="Students by grade" items={bands} values height={120} />
            {kinds.length > 1 && <BlockTicks label="Gender" options={kinds} value={genders} onChange={setGenders} />}
          </Insight>
          <Insight title="Scores">
            <Columns label={`Students by score, in tenths of the paper; highest ${fmt(Math.max(0, ...graphed))}, lowest ${fmt(graphed.length ? Math.min(...graphed) : 0)}`} items={spread} values height={120} />
          </Insight>
        </InsightRow>
      )}
    </div>
  );
}
