"use client";
// Results for a student and a parent (colleges and universities): the standing in one row, every subject of every semester in one
// table, then revaluation requests, backlogs, supplementary results and transcripts as tables of their own. A subject's row opens
// its marks and what can be asked for; the grade cards and marksheets are together behind the main button.
import { useState } from "react";
import Link from "@/components/ui/hover-link";
import { PageHeader } from "@/components/ui/page-header";
import { Button } from "@/components/ui/button";
import { Field, Input, Select } from "@/components/ui/field";
import { BarList, Columns, Filter, FilterBar } from "@/ui/parts";
import { BlockTicks } from "@/ui/block-ticks";
import { Checkbox, Choices, ConfirmDialog, FactsRow, FactsTable, Icon, Insight, InsightRow, SidePanel, StateButton } from "@/ui/kit";
import { downloadPdf, downloadPdfBook } from "@/lib/pdf";
import { consolidatedPdf, gradeCardPdf, suppMemoPdf } from "@/components/courses/grade-card-pdf";
import { consolidatedData, requestRevaluation, suppMemoData, withdrawRevaluation } from "@/app/dashboard/results/actions";
import { applySupplementary } from "@/app/dashboard/supplementary/actions";
import { photocopyLink } from "@/app/dashboard/exam-cell/actions";
import { reprintTranscript, requestTranscript, withdrawTranscriptRequest } from "@/app/dashboard/returns/actions";
import type { GradeCard } from "@/lib/data/results";
import { day, Line, money, Notice, num, openLink, Records, State, useAct, type StateKind } from "./records";

export type RevalRequest = { id: number; result_id: number; kind: string; status: string; old_grade: string | null; new_grade: string | null; old_ese: number | null; new_ese: number | null; note: string | null; decided_at: string | null; fee_pending: boolean };
export type Backlog = { course_id: number; semester_id: number; course_code: string; course_name: string; semester_no: number | null; attempts: number; last_grade: string };
export type Attempt = { code: string; name: string; attempt: number; grade: string; passed: boolean };
export type OpenSession = { session_id: number; session_name: string; for_semester_id: number | null; fee_per_course: number | null; registration_closes: string | null; kind?: string; all_semesters?: boolean; course_ids?: number[] | null };
export type Applied = { id: number; session_id: number; session_name: string; course_id: number; course_code: string; status: string; fee_due: number | null };
export type Standing = { cgpa: number | null; credits_earned: number; backlogs: number };
export type Transcript = { id: number; serial: string | null; issued_at: string; revoked_at: string | null };
export type TranscriptRequest = { id: number; copies: number; status: string; created_at: string };
export type Promotion = {
  outcome: "promote" | "atkt" | "provisional" | "year_back"; from_year: string; to_year: string; class_name: string | null; credits: number; backlogs: number;
  pending: string[]; reasons: string[]; deadline: string | null; time_flag: "ok" | "warn" | "over"; recheck: "cleared" | "now_fails" | null;
};
type Mark = GradeCard["courses"][number] & { sem: number | null; semId: number; published: string };

const KINDS = { revaluation: "Revaluation", retotalling: "Retotalling", photocopy: "Photocopy of the script" } as const;
type Kind = keyof typeof KINDS;
const kindWord = (k: string) => KINDS[k as Kind] ?? k;
/** an audit course: attended, no marks or grade (1119) */
const isAudit = (g: string) => g.startsWith("Audit");
const gradeWord = (g: string) => (g === "Ab" ? "Absent" : g === "W" ? "Withdrawn" : g);
const Grade = ({ g, ok }: { g: string; ok: boolean }) => <b className={ok ? undefined : "text-down"}>{gradeWord(g)}</b>;
const DELIVERY: [string, string][] = [["collect", "Collect it"], ["post", "Post"], ["courier", "Courier"], ["email", "Email"]];
// the same maximum everywhere goes in the heading; else it stands with each mark
const sameMax = (l: (number | null)[]) => { const s = [...new Set(l.filter((x) => x != null).map(Number))]; return s.length === 1 ? s[0] : null; };
const outOf = (v: number | null, max: number | null) => (v == null ? "" : max == null ? num(v) : `${num(v)}/${num(max)}`);

export function StudentResults({ cards, family, studentId, now, held, byUniversity, promotion, standing, backlogs, attempts, open: sessions, applied, requests, windowDays, fees, transcripts, transcriptRequests, transcriptFee, signers, verifyBase }: {
  cards: GradeCard[]; /** a parent with several children: whose results these are */ family: { id: number; name: string }[]; studentId: number; now: number;
  held: { semester_no: number | null; reason: string }[]; /** the university runs the exams and prints the grade cards (0942) */ byUniversity: boolean; promotion: Promotion | null;
  standing: Standing | null; backlogs: Backlog[]; attempts: Attempt[]; open: OpenSession[]; applied: Applied[]; requests: RevalRequest[]; windowDays: number; fees: Record<Kind, number | null>;
  transcripts: Transcript[]; transcriptRequests: TranscriptRequest[]; transcriptFee: number | null; signers: string[]; verifyBase: string;
}) {
  const act = useAct();
  const [open, setOpen] = useState<string | null>(null);
  const [ask, setAsk] = useState<Kind | "">("");
  const [paper, setPaper] = useState<string[]>([]);
  const [improving, setImproving] = useState<{ session: OpenSession; mark: Mark } | null>(null);
  const [tr, setTr] = useState({ copies: "1", purpose: "", sealed: false, delivery: "collect", address: "" });
  const show = (k: string | null) => { if (act.pending) return; act.setProblem(null); setAsk(""); setOpen(k); };
  const shut = () => { setAsk(""); setOpen(null); };

  const bySem = [...cards].sort((a, b) => (a.semester_no ?? 0) - (b.semester_no ?? 0));
  const last = bySem[bySem.length - 1], before = bySem[bySem.length - 2];
  const marks: Mark[] = [...bySem].reverse().flatMap((c) => c.courses.map((x) => ({ ...x, sem: c.semester_no, semId: c.semester_id, published: c.published_at })));
  const ciaMax = sameMax(marks.map((m) => m.cia_max)), eseMax = sameMax(marks.map((m) => m.ese_max));
  const total = (m: Mark) => (m.cia == null && m.ese == null ? null : Number(m.cia ?? 0) + Number(m.ese ?? 0));
  const totalMax = (m: Mark) => (m.cia_max == null && m.ese_max == null ? null : Number(m.cia_max ?? 0) + Number(m.ese_max ?? 0));
  const allMax = sameMax(marks.map(totalMax));
  const asked = requests.filter((r) => r.status !== "withdrawn");
  const markOf = new Map(marks.map((m) => [m.result_id, m]));

  const reqState = (r: RevalRequest, full?: boolean) => {
    const [kind, word]: [StateKind, string] = r.status === "requested" ? (r.fee_pending ? ["act", "Fee to pay"] : ["word", "Waiting for the exam cell"]) : r.status === "forwarded" ? ["word", "Sent to the university"]
      : r.status === "revised" ? ["ok", "Revised"] : r.status === "no_change" ? ["word", "No change"] : r.status === "supplied" ? ["ok", "Ready"] : r.status === "rejected" ? ["no", "Declined"] : ["word", r.status];
    return <State kind={kind} word={word} full={full} />;
  };
  const mineOf = (b: Backlog) => applied.find((a) => a.course_id === b.course_id && a.status === "registered");
  const sessionOf = (b: Backlog) => sessions.find((o) => o.kind !== "improvement" && (o.for_semester_id === b.semester_id || (o.all_semesters && (o.course_ids ?? []).includes(b.course_id))));
  const backState = (b: Backlog) => { const mine = mineOf(b); return mine ? (mine.fee_due ? <State kind="act" word="Fee to pay" /> : <State kind="word" word="Applied" />) : sessionOf(b) ? <State kind="act" word="Apply" /> : <State kind="word" word="No exam open" />; };

  const problem = act.problem && <p role="alert" className="kc-warn mt-5"><Icon name="warning-circle" size={18} />{act.problem}</p>;
  const payLink = <Link prefetch={false} href="/dashboard/fees" className="underline underline-offset-[3px]">Pay in Fees</Link>;
  const issued = transcripts.filter((t) => !t.revoked_at), waiting = transcriptRequests.find((r) => r.status === "requested");
  const papers = [
    ...issued.map((t) => ({ key: `t${t.id}`, t, r: null as TranscriptRequest | null, what: t.serial ? `Transcript ${t.serial}` : "Transcript", at: t.issued_at })),
    ...transcriptRequests.filter((r) => r.status === "requested" || r.status === "rejected" || r.status === "declined").map((r) => ({ key: `q${r.id}`, t: null as Transcript | null, r, what: r.copies === 1 ? "1 copy" : `${r.copies} copies`, at: r.created_at })),
  ].sort((a, b) => b.at.localeCompare(a.at));
  const paperState = (p: (typeof papers)[number], full?: boolean) => p.t ? <State kind="ok" word="Issued" full={full} /> : p.r!.status === "requested" ? <State kind="word" word="With the exam cell" /> : <State kind="no" word="Declined" full={full} />;

  const panel = (() => {
    if (!open) return null;
    const id = Number(open.slice(1));
    if (open === "cards") return {
      title: byUniversity ? "Marksheets" : "Grade cards",
      body: (
        <>
          <table className="kc-table w-full text-left">
            <thead><tr><th>Paper</th><th className="w-36 text-center">Download</th></tr></thead>
            <tbody>
              {!byUniversity && [...bySem].reverse().map((c) => (
                <tr key={c.token}><th scope="row">Grade card, semester {c.semester_no ?? ""}</th><td className="text-center"><Get label={`Download the grade card of semester ${c.semester_no ?? ""}`} busy={act.pending} go={() => act.make(async () => { await downloadPdf(gradeCardPdf(c, verifyBase + c.token, signers)); })} /></td></tr>
              ))}
              <tr><th scope="row">Consolidated marksheet</th><td className="text-center"><Get label="Download the consolidated marksheet" busy={act.pending} go={() => act.make(async () => { const d = await consolidatedData(studentId); await downloadPdf(consolidatedPdf(d.student, d.rows, d.standing, d.percent, undefined, d.external)); })} /></td></tr>
              <tr><th scope="row">Supplementary and improvement memos</th><td className="text-center"><Get label="Download the supplementary and improvement memos" busy={act.pending} go={() => act.make(async () => {
                const rows = await suppMemoData(studentId);
                if (!rows.length) return "No supplementary or improvement results yet.";
                const d = await consolidatedData(studentId);
                await downloadPdfBook([...new Set(rows.map((r) => r.session_id))].map((sid) => suppMemoPdf(d.student, rows.filter((r) => r.session_id === sid), signers)), "Supplementary and improvement memos");
              })} /></td></tr>
            </tbody>
          </table>
          {problem}
        </>
      ),
    };
    if (open === "transcript") {
      const copies = Number(tr.copies) || 1;
      return {
        title: "Ask for a transcript",
        body: (
          <div className="space-y-6">
            <Field label="Copies" htmlFor="tr-copies"><Input id="tr-copies" inputMode="numeric" value={tr.copies} onChange={(e) => setTr({ ...tr, copies: e.target.value })} /></Field>
            <Field label="What it is for" htmlFor="tr-for"><Input id="tr-for" value={tr.purpose} onChange={(e) => setTr({ ...tr, purpose: e.target.value })} /></Field>
            <Field label="How you get it" htmlFor="tr-by"><Select id="tr-by" value={tr.delivery} onChange={(e) => setTr({ ...tr, delivery: e.target.value })}>{DELIVERY.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</Select></Field>
            {tr.delivery !== "collect" && <Field label={tr.delivery === "email" ? "Email address" : "Address"} htmlFor="tr-to"><Input id="tr-to" required value={tr.address} onChange={(e) => setTr({ ...tr, address: e.target.value })} /></Field>}
            <Checkbox label="Sealed copies" checked={tr.sealed} onChange={(e) => setTr({ ...tr, sealed: e.target.checked })} />
            {transcriptFee ? <FactsTable facts={[["Fee", money(Number(transcriptFee) * copies)]]} /> : null}
            {problem}
          </div>
        ),
        foot: <StateButton state={act.pending ? "working" : act.problem ? "failed" : "ready"} ready="Send request" working="Sending" done="Sent" disabled={tr.delivery !== "collect" && !tr.address.trim()}
          onClick={() => act.run(() => requestTranscript(studentId, copies, tr.purpose, tr.sealed, tr.delivery, tr.address), shut)} />,
      };
    }
    if (open[0] === "m") {
      const m = markOf.get(id);
      if (!m) return null;
      const mine = asked.filter((r) => r.result_id === m.result_id);
      const until = new Date(m.published).getTime() + (windowDays + 1) * 86_400_000;
      const kinds = (Object.keys(KINDS) as Kind[]).filter((k) => !mine.some((r) => r.kind === k));
      const canAsk = now < until && m.grade !== "Ab" && m.grade !== "W" && !isAudit(m.grade) && !requests.some((r) => r.result_id === m.result_id && r.status === "requested") && kinds.length > 0;
      const improve = sessions.find((o) => o.kind === "improvement" && o.for_semester_id === m.semId);
      const improved = applied.find((a) => a.course_id === m.course_id && a.status === "registered" && !backlogs.some((b) => b.course_id === m.course_id));
      return {
        title: m.name,
        body: (
          <>
            <FactsTable facts={[["Code", m.code], ["Semester", m.sem], ["Credits", num(m.credits)], ["Internal", outOf(m.cia, m.cia_max)], ["External", outOf(m.ese, m.ese_max)], ["Total", outOf(total(m), totalMax(m))],
              ["Grade", <Grade key="g" g={m.grade} ok={m.passed} />], ["Grade point", isAudit(m.grade) ? null : num(m.point)], ["Grace marks", m.grace ? num(m.grace) : null], ...mine.map((r): [string, React.ReactNode] => [kindWord(r.kind), reqState(r, true)]),
              ["Improvement", improved && `Applied, ${improved.session_name}`]]} />
            {improve && m.passed && !isAudit(m.grade) && !improved && <Button variant="subtle" className="mt-6" disabled={act.pending} onClick={() => setImproving({ session: improve, mark: m })}>Improve this grade</Button>}
            {canAsk && (
              <div className="mt-7">
                <p className="kc-label mb-2">Ask the exam cell for</p>
                <Choices label="Ask the exam cell for" value={ask} onChange={([v]) => setAsk(v as Kind)} options={kinds.map((k) => ({ value: k, label: fees[k] ? `${KINDS[k]}, ${money(fees[k]!)}` : KINDS[k] }))} />
                <p className="mt-3">Last day {day(new Date(until - 86_400_000).toISOString())}</p>
              </div>
            )}
            {problem}
          </>
        ),
        foot: canAsk ? <StateButton state={act.pending ? "working" : act.problem ? "failed" : "ready"} ready="Send request" working="Sending" done="Sent" disabled={!ask} onClick={() => ask && act.run(() => requestRevaluation(m.result_id, ask), shut)} /> : undefined,
      };
    }
    if (open[0] === "r") {
      const r = asked.find((x) => x.id === id);
      if (!r) return null;
      const m = markOf.get(r.result_id);
      return {
        title: kindWord(r.kind),
        body: (
          <>
            <FactsTable facts={[["Subject", m?.name], ["Code", m?.code], ["Semester", m?.sem], ["Status", reqState(r, true)], ["Decided on", day(r.decided_at)],
              ["External", r.status === "revised" && `${num(r.old_ese)} to ${num(r.new_ese)}`], ["Grade", r.status === "revised" && `${r.old_grade} to ${r.new_grade}`], ["Note", r.note], ["Fee", r.status === "requested" && r.fee_pending && payLink]]} />
            {problem}
          </>
        ),
        foot: r.kind === "photocopy" && r.status === "supplied" ? <Button disabled={act.pending} onClick={() => { const go = openLink(() => photocopyLink(r.id)); act.make(() => go); }}><Icon name="download-simple" size={18} />Download</Button>
          : r.status === "requested" ? <Button variant="subtle" disabled={act.pending} onClick={() => act.run(() => withdrawRevaluation(r.id), shut)}>Withdraw request</Button> : undefined,
      };
    }
    if (open[0] === "b") {
      const b = backlogs.find((x) => x.course_id === id);
      if (!b) return null;
      const mine = mineOf(b), session = mine ? undefined : sessionOf(b);
      return {
        title: b.course_name,
        body: (
          <>
            <FactsTable facts={[["Code", b.course_code], ["Semester", b.semester_no], ["Attempts", b.attempts], ["Last grade", <Grade key="g" g={b.last_grade} ok={false} />], ["Status", backState(b)], ["Exam", mine?.session_name ?? session?.session_name],
              ["Apply by", session && day(session.registration_closes)], ["Exam fee", mine ? !!mine.fee_due && <>{money(mine.fee_due)}<br />{payLink}</> : session?.fee_per_course ? money(session.fee_per_course) : null]]} />
            {problem}
          </>
        ),
        foot: session ? <StateButton state={act.pending ? "working" : act.problem ? "failed" : "ready"} ready="Apply for the exam" working="Applying" done="Applied" onClick={() => act.run(() => applySupplementary(session.session_id, studentId, b.course_id), shut)} /> : undefined,
      };
    }
    const p = papers.find((x) => x.key === open);
    if (!p) return null;
    return {
      title: p.t ? "Transcript" : "Transcript request",
      body: <><FactsTable facts={[["Number", p.t?.serial], ["Copies", p.r?.copies], [p.t ? "Issued on" : "Asked on", day(p.at)], ["Status", paperState(p, true)]]} />{problem}</>,
      foot: p.t ? (
        <Button disabled={act.pending} onClick={() => { const t = p.t!; act.make(async () => {
          const r = await reprintTranscript(t.id);
          if (!r.ok) return r.error;
          await downloadPdf(consolidatedPdf(r.student, r.rows, r.standing, r.percent, { verifyUrl: verifyBase + r.token, signers, serial: r.serial }, r.external));
        }); }}><Icon name="download-simple" size={18} />Download</Button>
      ) : p.r!.status === "requested" ? <Button variant="subtle" disabled={act.pending} onClick={() => act.run(() => withdrawTranscriptRequest(p.r!.id), shut)}>Withdraw request</Button> : undefined,
    };
  })();

  const cgpa = standing?.cgpa ?? last?.cgpa ?? null;
  // a rise or a fall only where the figure is the last published one: a supplementary result moves it without a new grade card
  const step = cgpa != null && last?.cgpa != null && before?.cgpa != null && Number(cgpa) === Number(last.cgpa) ? Math.round((Number(cgpa) - Number(before.cgpa)) * 100) / 100 : 0;
  const lastMarks = last ? marks.filter((m) => m.semId === last.semester_id && total(m) != null && totalMax(m)) : [];
  const failed = backlogs.map((b) => b.course_name);
  // internal or external, ticked under the marks of the last semester: the bars are drawn for that part alone
  const only = paper.length === 1 ? (paper[0] as "cia" | "ese") : null;
  const scored = (m: Mark) => (only === "cia" ? m.cia : only === "ese" ? m.ese : total(m));
  const scoredMax = (m: Mark) => (only === "cia" ? m.cia_max : only === "ese" ? m.ese_max : totalMax(m));
  const lastBars = lastMarks.filter((m) => scored(m) != null && scoredMax(m));
  const twoParts = lastMarks.some((m) => m.cia != null && m.cia_max) && lastMarks.some((m) => m.ese != null && m.ese_max);
  const promoted = promotion && (promotion.outcome === "year_back" ? `Repeating the year in ${promotion.to_year}` : `${promotion.outcome === "provisional" ? "Promoted for now to" : "Promoted to"} ${promotion.class_name ?? promotion.to_year}`);
  const insights = [
    cgpa != null && (
      <Insight key="cgpa" title="CGPA" figure={num(cgpa)} change={step ? { by: Math.abs(step).toFixed(2), up: step > 0 } : undefined} word={step && before?.semester_no ? `since semester ${before.semester_no}` : undefined}>
        <p>{num(standing?.credits_earned ?? bySem.reduce((a, c) => a + c.credits_earned, 0))} credits earned</p>
      </Insight>
    ),
    bySem.filter((c) => c.sgpa != null).length > 1 && (
      <Insight key="sgpa" title="SGPA by semester">
        <Columns label="SGPA by semester" values height={76} format={(n) => (Number.isInteger(n) ? String(n) : n.toFixed(1))} items={bySem.filter((c) => c.sgpa != null).map((c, i) => ({ key: c.token, label: String(c.semester_no ?? i + 1), value: Number(c.sgpa), tip: `Semester ${c.semester_no ?? ""}: SGPA ${num(c.sgpa)}, ${num(c.credits_earned)}/${num(c.credits_registered)} credits` }))} />
      </Insight>
    ),
    lastMarks.length > 0 && (
      <Insight key="last" title={`Marks in semester ${last.semester_no ?? ""}`}>
        <div className="[&_.ct-bl-row]:min-h-5!"><BarList label={`Marks in semester ${last.semester_no ?? ""}`} max={100} limit={6} items={lastBars.map((m) => ({ key: m.code, label: m.name, value: (Number(scored(m)) / Number(scoredMax(m))) * 100, text: num(Number(scored(m))), note: `${m.name}: ${outOf(Number(scored(m)), Number(scoredMax(m)))}` }))} /></div>
        {twoParts && <BlockTicks label="Part of the marks" options={[{ key: "cia", label: "Internal" }, { key: "ese", label: "External" }]} value={paper} onChange={setPaper} />}
      </Insight>
    ),
    backlogs.length > 0 && <Insight key="back" title={backlogs.length === 1 ? "Backlog" : "Backlogs"} figure={backlogs.length} bad>{failed.slice(0, 2).map((f) => <p key={f} className="truncate" title={f}>{f}</p>)}</Insight>,
  ].filter(Boolean);
  const showPapers = !byUniversity && studentId > 0 && (cards.length > 0 || transcripts.length > 0 || transcriptRequests.length > 0);

  return (
    <div>
      <PageHeader title="Results" actions={studentId > 0 && cards.length > 0 && <Button aria-expanded={open === "cards"} onClick={() => show("cards")}><Icon name="download-simple" size={18} />{byUniversity ? "Marksheets" : "Grade card"}</Button>} />
      {family.length > 1 && (
        <FilterBar label="Child"><Filter label="Student" items={family.map((k) => ({ href: `?child=${k.id}`, label: k.name, active: k.id === studentId }))} /></FilterBar>
      )}
      {held.map((h, i) => <Line key={i} bad>{h.semester_no ? `The result of semester ${h.semester_no}` : "A result"} is held back: {h.reason}. Speak to the office.</Line>)}
      {promotion?.recheck === "now_fails" && <Line bad>The new results are short of the rule for promotion. Speak to the exam cell.</Line>}
      {promotion?.deadline && promotion.time_flag === "over" && <Line bad>The time allowed to finish the programme ended on {day(promotion.deadline)}. Speak to the exam cell.</Line>}
      {promotion && <FactsRow facts={[[`${promotion.from_year} to ${promotion.to_year}`, promoted], ["Credits earned", num(promotion.credits)], ["Backlogs", promotion.backlogs || null], ["Waiting for", promotion.outcome === "provisional" && promotion.pending.join(", ")],
        ["Why", promotion.outcome === "year_back" && promotion.reasons.filter((r) => !r.startsWith("Time limit")).join(", ")], ["Finish the programme by", promotion.time_flag === "warn" && day(promotion.deadline)]]} />}
      {byUniversity && <Line>The university prints the grade cards and transcripts.</Line>}

      {/* one figure alone would stand in a very wide block: then it is a fact */}
      {insights.length > 1 ? <InsightRow>{insights}</InsightRow> : <FactsRow facts={[["CGPA", cgpa != null && num(cgpa)], ["Backlogs", backlogs.length || null]]} />}

      {(cards.length > 0 || !held.length) && (
        <Records title="Marks by semester" rows={marks} rowKey={(m) => `m${m.result_id}`} name={(m) => `${m.name}, semester ${m.sem ?? ""}`} none="No results published yet" open={open} onOpen={show}
          phone={(m) => ({ title: m.name, line: m.code, act: "View", chips: [{ text: `Grade ${gradeWord(m.grade)}`, tone: m.passed ? "good" : "bad" }, total(m) != null && { text: `Total ${outOf(total(m), allMax ?? totalMax(m))}` }, m.cia != null && { text: `Internal ${outOf(m.cia, ciaMax ?? m.cia_max)}` }, m.ese != null && { text: `External ${outOf(m.ese, eseMax ?? m.ese_max)}` }] })}
          filters={[{ key: "sem", label: "Semester", all: "All semesters", start: last ? String(last.semester_id) : "", options: [...bySem].reverse().map((c) => ({ value: String(c.semester_id), label: `Semester ${c.semester_no ?? ""}` })), test: (m, v) => String(m.semId) === v }]}
          cols={[
            { head: "Subject", cell: (m) => m.name, lead: true },
            { head: "Code", cell: (m) => m.code, width: "11%" },
            { head: "Semester", cell: (m) => m.sem, align: "c", width: "8.5%" },
            { head: "Credits", cell: (m) => num(m.credits), align: "c", width: "8%" },
            { head: ciaMax ? `Internal /${ciaMax}` : "Internal", cell: (m) => outOf(m.cia, ciaMax ? null : m.cia_max), align: "c", width: "10%" },
            { head: eseMax ? `External /${eseMax}` : "External", cell: (m) => outOf(m.ese, eseMax ? null : m.ese_max), align: "c", width: "10%" },
            { head: allMax ? `Total /${allMax}` : "Total", cell: (m) => <b className={m.passed ? undefined : "text-down"}>{outOf(total(m), allMax ? null : totalMax(m))}</b>, align: "c", width: "10%" },
            { head: "Grade", cell: (m) => <Grade g={m.grade} ok={m.passed} />, align: "c", width: "7.5%" },
          ]} />
      )}
      {backlogs.length > 0 && (
        <Records title="Backlogs" named rows={backlogs} rowKey={(b) => `b${b.course_id}`} name={(b) => b.course_name} none="" open={open} onOpen={show}
          phone={(b) => ({ title: b.course_name, line: b.course_code, act: !mineOf(b) && sessionOf(b) ? "Apply" : "View", chips: [{ text: `Semester ${b.semester_no ?? ""}` }, { text: `${b.attempts} ${b.attempts === 1 ? "attempt" : "attempts"}` }, mineOf(b) ? (mineOf(b)!.fee_due ? { text: "Fee to pay", tone: "bad" } : { text: "Applied", tone: "good" }) : !sessionOf(b) && { text: "No exam open" }] })}
          cols={[
            { head: "Subject", cell: (b) => b.course_name, lead: true },
            { head: "Code", cell: (b) => b.course_code, width: "11%" },
            { head: "Semester", cell: (b) => b.semester_no, align: "c", width: "9%" },
            { head: "Attempts", cell: (b) => b.attempts, align: "c", width: "9%" },
            { head: "Last grade", cell: (b) => <Grade g={b.last_grade} ok={false} />, align: "c", width: "9.5%" },
            { head: "Exam", cell: (b) => mineOf(b)?.session_name ?? sessionOf(b)?.session_name, width: "22%" },
            { head: "Status", cell: (b) => backState(b), align: "c", width: "12%" },
          ]} />
      )}
      {attempts.length > 0 && (
        <Records title="Supplementary results" named rows={attempts} rowKey={(a) => `${a.code}-${a.attempt}`} name={(a) => a.name} none=""
          phone={(a) => ({ title: a.name, line: a.code, chips: [{ text: a.passed ? "Passed" : a.grade === "Ab" ? "Absent" : "Not passed", tone: a.passed ? "good" : "bad" }, { text: `Grade ${gradeWord(a.grade)}` }, { text: `Attempt ${a.attempt}` }] })}
          cols={[
            { head: "Subject", cell: (a) => a.name, lead: true },
            { head: "Code", cell: (a) => a.code, width: "18%" },
            { head: "Attempt", cell: (a) => a.attempt, align: "c", width: "14%" },
            { head: "Grade", cell: (a) => <Grade g={a.grade} ok={a.passed} />, align: "c", width: "14%" },
            { head: "Result", cell: (a) => <State kind={a.passed ? "ok" : "no"} word={a.passed ? "Passed" : a.grade === "Ab" ? "Absent" : "Not passed"} />, align: "c", width: "14%" },
          ]} />
      )}
      {asked.length > 0 && (
        <Records title="Revaluation requests" named rows={asked} rowKey={(r) => `r${r.id}`} name={(r) => `${kindWord(r.kind)}, ${markOf.get(r.result_id)?.name ?? ""}`} none="" open={open} onOpen={show}
          phone={(r) => ({ title: markOf.get(r.result_id)?.name ?? kindWord(r.kind), line: reqState(r, true), act: "View", chips: [{ text: kindWord(r.kind) }, r.decided_at && { text: day(r.decided_at) }] })}
          cols={[
            { head: "Subject", cell: (r) => markOf.get(r.result_id)?.name, lead: true },
            { head: "Semester", cell: (r) => markOf.get(r.result_id)?.sem, align: "c", width: "9%" },
            { head: "Request", cell: (r) => kindWord(r.kind), width: "22%" },
            { head: "Decided on", cell: (r) => day(r.decided_at), width: "17%" },
            { head: "Status", cell: (r) => reqState(r), align: "c", width: "22%" },
          ]} />
      )}
      {showPapers && (
        <Records title="Transcripts" named rows={papers} rowKey={(p) => p.key} name={(p) => p.what} none="No transcripts yet" open={open} onOpen={show}
          phone={(p) => ({ title: p.what, line: paperState(p, true), act: "View", chips: [{ text: day(p.at) }] })}
          right={!waiting && <Button size="sm" variant="subtle" aria-expanded={open === "transcript"} onClick={() => show("transcript")}>Ask for a transcript</Button>}
          cols={[
            { head: "Transcript", cell: (p) => p.what, lead: true },
            { head: "Asked or issued on", cell: (p) => day(p.at), width: "30%" },
            { head: "Status", cell: (p) => paperState(p), align: "c", width: "22%" },
          ]} />
      )}

      <SidePanel open={!!panel} title={panel?.title ?? ""} onClose={() => show(null)} foot={panel?.foot}>{panel?.body}</SidePanel>
      <ConfirmDialog open={!!improving} title={`Apply to improve ${improving?.mark.name ?? ""}?`} confirm="Apply" keep="Go back" busy={act.pending} onClose={() => setImproving(null)}
        onConfirm={() => { const x = improving!; setImproving(null); act.run(() => applySupplementary(x.session.session_id, studentId, x.mark.course_id), shut); }}>
        <p>{improving?.session.session_name}{improving?.session.fee_per_course ? `, fee ${money(improving.session.fee_per_course)}` : ""}</p>
      </ConfirmDialog>
      <Notice said={act.said} onClose={act.hush} />
    </div>
  );
}

function Get({ label, busy, go }: { label: string; busy: boolean; go: () => void }) {
  return <button type="button" className="ct-icon-btn" aria-label={label} title={label} disabled={busy} onClick={go}><Icon name="download-simple" size={18} /></button>;
}
