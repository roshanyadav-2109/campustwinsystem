"use client";
import { useEffect, useState } from "react";
import { listSurveys, saveSurvey, setSurveyStatus, deleteSurvey, makeInvites, importResponses, surveyResults, surveyItems,
  type SurveyKind, type SurveyRow, type SurveyResult, type SurveyItem } from "@/app/dashboard/accreditation/obe-actions";
import { saveCsv } from "@/components/accreditation/csv";
import { AlumniSend } from "@/components/linkd/alumni-send";
import { type Msg, Said, useRun, Qr, parseCsv, lv } from "@/components/accreditation/obe-ui";
import { Facts, usePanelOpen } from "@/components/student/record-list";
import { Records, State, day } from "@/components/student/records";
import { FilePick } from "@/components/student/file-pick";
import { Btn, BtnRow, Columns, FilterBar, Fld, Input, Note, Select, Textarea } from "@/ui/parts";
import { Choices, ConfirmDialog, SidePanel } from "@/ui/kit";
import { FigBlock, FigBlocks } from "@/ui/fig-blocks";

const KIND: Record<SurveyKind, string> = { course_exit: "Course exit", programme_exit: "Programme exit", alumni: "Alumni", employer: "Employer" };
const WHO: Record<SurveyKind, string> = {
  course_exit: "The course's students answer in CampusTwin, without their names.",
  programme_exit: "Final year students answer in CampusTwin, without their names.",
  alumni: "Alumni have no CampusTwin sign-in: share the public link or QR, or make one link for each person.",
  employer: "Employers have no CampusTwin sign-in: share the public link or QR, or make one link for each person.",
};
const STATUS = { draft: "Draft", open: "Open", closed: "Closed" };

// Indirect attainment (0491): CO-wise course-exit surveys and PO-wise programme-exit, alumni and employer surveys.
export function Surveys({ scope, picker }: { scope: { course: number } | { programme: number }; picker: React.ReactNode }) {
  const isCourse = "course" in scope, kinds: SurveyKind[] = isCourse ? ["course_exit"] : ["programme_exit", "alumni", "employer"];
  const [msg, setMsg] = useState<Msg>(null);
  const [rows, setRows] = useState<SurveyRow[] | null>(null);
  const [open, setOpen] = usePanelOpen<string>(null);            // a survey's id, or "new"
  const [f, setF] = useState({ kind: kinds[0], title: "", closes: "", scale: "5" });
  const refresh = async () => {
    const r = await listSurveys();
    if (r.ok) setRows(r.data.filter((s) => (isCourse ? s.course_id === scope.course : s.programme_id === (scope as { programme: number }).programme)));
    else { setRows([]); setMsg({ ok: false, text: r.error }); }
  };
  const { pending, start, run } = useRun(refresh, setMsg);
  const key = isCourse ? `c${scope.course}` : `p${(scope as { programme: number }).programme}`;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { start(refresh); }, [key]);
  const create = () => run((async () => {
    const r = await saveSurvey(null, { kind: f.kind, ...(isCourse ? { course_id: scope.course } : { programme_id: (scope as { programme: number }).programme }),
      title: f.title || `${KIND[f.kind]} survey`, scale_max: Number(f.scale), closes_at: f.closes ? new Date(f.closes + "T23:59:00").toISOString() : null });
    if (r.ok) { setF({ ...f, title: "" }); setOpen(String(r.data)); }
    return r;
  })(), "Saved as a draft. Open it when ready.");
  const now = rows?.find((s) => String(s.id) === open);
  return (
    <>
      <FilterBar label="Surveys" right={<Btn kind="primary" icon="new" onClick={() => { setMsg(null); setOpen("new"); }}>New survey</Btn>}>{picker}</FilterBar>
      {!open && <Said msg={msg} onClose={() => setMsg(null)} />}
      {!rows ? <p role="status">Opening the surveys</p> : <Records title="Surveys" rows={rows} rowKey={(s) => String(s.id)} name={(s) => s.title} none="No surveys this year yet" page={25} open={open} onOpen={(id) => { setMsg(null); setOpen(id); }}
        cols={[{ head: "Survey", cell: (s) => s.title, lead: true }, ...(isCourse ? [] : [{ head: "Who answers", cell: (s: SurveyRow) => KIND[s.kind], width: "17%" }]), { head: "Closes", cell: (s) => day(s.closes_at), width: "15%" }, { head: "Answers", cell: (s) => (s.asked != null ? `${s.answered}/${s.asked}` : s.responses), align: "r", width: "13%" }, { head: "Status", cell: (s) => <State kind="word" word={STATUS[s.status]} />, width: "12%" }]} />}
      <SidePanel open={open === "new" || !!now} onClose={() => setOpen(null)} title={now?.title ?? "New survey"}
        foot={now?.can_edit ? <SurveyFoot s={now} busy={pending} run={run} onGone={() => setOpen(null)} problem={msg && !msg.ok ? msg.text : null} /> : !now && <Btn kind="primary" disabled={pending} onClick={create}>{pending ? "Saving" : "Make the survey"}</Btn>}>
        {msg && <div className="mb-5"><Note ok={msg.ok}>{msg.text}</Note></div>}
        {now ? <Detail key={`${now.id}-${now.status}`} s={now} onChange={refresh} /> : open === "new" && <div className="space-y-5">
          {kinds.length > 1 && <Fld label="Who answers"><Choices label="Who answers" value={f.kind} onChange={([k]) => setF({ ...f, kind: k as SurveyKind })} options={kinds.map((k) => ({ value: k, label: KIND[k] }))} /></Fld>}
          <p>{WHO[f.kind]} Each question asks how well one {isCourse ? "course" : "programme"} outcome was reached.</p>
          <Fld label="Title" htmlFor="sv-t"><Input id="sv-t" maxLength={160} placeholder={`${KIND[f.kind]} survey`} value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} /></Fld>
          <div className="grid grid-cols-2 gap-4"><Fld label="Scale" htmlFor="sv-s"><Select required id="sv-s" value={f.scale} onChange={(e) => setF({ ...f, scale: e.target.value })}><option value="3">1 to 3</option><option value="4">1 to 4</option><option value="5">1 to 5</option></Select></Fld><Fld label="Closes on" htmlFor="sv-c"><Input id="sv-c" type="date" value={f.closes} onChange={(e) => setF({ ...f, closes: e.target.value })} /></Fld></div>
        </div>}
      </SidePanel>
    </>
  );
}

function SurveyFoot({ s, busy, run, onGone, problem }: { s: SurveyRow; busy: boolean; run: (p: Promise<{ ok: boolean; message?: string; error?: string }>, ok?: string) => void; onGone: () => void; problem: string | null }) {
  const [sure, setSure] = useState(false);
  return (
    <>
      {s.status !== "open" ? <Btn kind="primary" disabled={busy} onClick={() => run(setSurveyStatus(s.id, "open"), s.kind === "course_exit" || s.kind === "programme_exit" ? "Open. Students are told in the app." : "Open. Share the link below.")}>Open the survey</Btn>
        : <Btn disabled={busy} onClick={() => run(setSurveyStatus(s.id, "closed"), "Closed.")}>Close the survey</Btn>}
      {s.status === "draft" && <Btn disabled={busy} onClick={() => run(saveSurvey(s.id, { title: s.title, closes_at: s.closes_at }), "Questions taken from the outcomes again.")}>Refresh questions</Btn>}
      <Btn kind="danger" disabled={busy} onClick={() => setSure(true)}>Remove</Btn>
      <ConfirmDialog open={sure} onClose={() => setSure(false)} title="Remove this survey and its answers?" confirm="Remove" busy={busy} error={problem} onConfirm={() => run((async () => { const r = await deleteSurvey(s.id); if (r.ok) { setSure(false); onGone(); } return r; })(), "Removed.")} />
    </>
  );
}

function Detail({ s, onChange }: { s: SurveyRow; onChange: () => Promise<void> }) {
  const [results, setResults] = useState<SurveyResult[]>([]);
  const [items, setItems] = useState<SurveyItem[]>([]);
  const [labels, setLabels] = useState(""); const [csv, setCsv] = useState("");
  const load = async () => {
    const [r, i] = await Promise.all([surveyResults(s.id), surveyItems(s.id)]);
    if (r.ok) setResults(r.data); if (i.ok) setItems(i.data);
  };
  const { msg, setMsg, pending, start, run } = useRun(async () => { await onChange(); await load(); });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { start(load); }, [s.id]);
  const publicKind = s.kind === "alumni" || s.kind === "employer", origin = typeof window !== "undefined" ? window.location.origin : "";
  const link = s.link_token ? `${origin}/survey/${s.link_token}` : null;
  const code = (prompt: string) => prompt.split(":")[0].trim(), codes = items.map((i) => code(i.prompt));
  const makeLinks = () => run((async () => {
    const r = await makeInvites(s.id, labels.split(/\r?\n/).filter((l) => l.trim()));
    if (r.ok) { saveCsv(`Invite links - ${s.title}.csv`, ["Sent to", "Link (single use)"], r.data.map((x) => [x.label ?? "", `${origin}/survey/${x.token}`])); setLabels(""); }
    return r;
  })(), "Links made and downloaded. Each works once.");
  // CSV: optional name and organisation columns, then one column per outcome code (PO1, PSO1 or CO1)
  const doImport = () => {
    const rows = parseCsv(csv);
    if (rows.length < 2) { setMsg({ ok: false, text: "Paste the header row and at least one answer row." }); return; }
    const head = rows[0].map((h) => h.toUpperCase());
    const nameCol = head.findIndex((h) => /^NAME/.test(h)), orgCol = head.findIndex((h) => /^(ORG|COMPANY|EMPLOYER)/.test(h));
    const cols = items.map((it) => ({ id: it.id, col: head.indexOf(code(it.prompt).toUpperCase()) })).filter((c) => c.col >= 0);
    if (!cols.length) { setMsg({ ok: false, text: `No column matches the outcome codes (${codes.join(", ")}).` }); return; }
    const out = rows.slice(1).map((r) => ({ name: nameCol >= 0 ? r[nameCol] : undefined, organisation: orgCol >= 0 ? r[orgCol] : undefined,
      ratings: Object.fromEntries(cols.map((c) => { const v = r[c.col]; return [String(c.id), v === "" || v == null ? null : Number.isFinite(Number(v)) ? Number(v) : (v as unknown as number)]; })) }));
    run((async () => { const r = await importResponses(s.id, out); if (r.ok) setCsv(""); return r; })(), `Imported ${out.length} answer${out.length > 1 ? "s" : ""}.`);
  };
  return (
    <div className="space-y-7">
      {msg && <Note ok={msg.ok}>{msg.text}</Note>}
      <Facts facts={[["Status", STATUS[s.status]], ["Who answers", KIND[s.kind]], ["Closes", day(s.closes_at)], ["Answers", s.asked != null ? `${s.responses}, ${s.answered}/${s.asked} asked` : s.responses], ["Single-use links", s.invites ? `${s.invites} made, ${s.invites_used} used` : null]]} />
      {publicKind && s.can_edit && <section className="space-y-4"><h3 className="text-[16px] font-semibold">Share it</h3>
        {link ? <div className="flex flex-wrap items-start gap-4 rounded-[8px] bg-panel p-4"><Qr text={link} /><div className="min-w-0 flex-1 basis-40 space-y-2"><p className="break-all">{link}</p><p>Anyone with it can answer, 5 answers an hour from one address.</p><Btn icon="copy" onClick={() => { void navigator.clipboard?.writeText(link); setMsg({ ok: true, text: "Link copied." }); }}>Copy the link</Btn></div></div> : <p>Open the survey to get its public link and QR.</p>}
        <Fld label="One link for each person" hint="A name or address on each line" htmlFor="sv-l"><Textarea id="sv-l" rows={3} placeholder={"Alumnus, batch 2022\nHR, Acme Ltd"} value={labels} onChange={(e) => setLabels(e.target.value)} /></Fld>
        <Btn icon="download" disabled={pending || !labels.trim()} onClick={makeLinks}>Make the links</Btn>
        {s.kind === "alumni" && <AlumniSend survey={s.id} open={s.status === "open"} />}</section>}
      <section className="space-y-3"><div className="flex min-h-8 items-center gap-3"><h3 className="mr-auto text-[16px] font-semibold">Results</h3>{results.length > 0 && <Btn size={28} icon="download" onClick={() => saveCsv(`Survey results - ${s.title}.csv`, ["Outcome", "Answers", "Average", "Level (0-3)", ...Array.from({ length: s.scale_max }, (_, i) => `Rated ${i + 1}`)], results.map((r) => [r.prompt, r.answers, r.average ?? "", r.level ?? "", ...r.spread]))}>Download</Btn>}</div>
        {!results.some((r) => r.answers) && <p>No answers yet.</p>}
        {results.map((r) => <div key={r.item_id} className="rounded-[8px] bg-panel p-4"><p className="font-semibold">{r.prompt}</p>{r.answers > 0 && <><div className="mt-3"><FigBlocks><FigBlock label="Answers" value={r.answers} /><FigBlock label="Average" value={lv(r.average)} /><FigBlock label="Level, 0 to 3" value={lv(r.level)} /></FigBlocks></div><Columns label="Answers" height={70} values items={r.spread.map((n, i) => ({ key: String(i), label: String(i + 1), value: n }))} /></>}</div>)}</section>
      {s.can_edit && <details><summary className="cursor-pointer font-semibold">Answers collected elsewhere</summary>
        <div className="mt-4 space-y-4"><p>A table with a header row: Name and Organisation if you have them, then {codes.join(", ")} with 1 to {s.scale_max}. Empty cells are left out.</p>
          <BtnRow align="start"><Btn icon="download" onClick={() => saveCsv(`Template - ${s.title}.csv`, ["Name", "Organisation", ...codes], [])}>Download the template</Btn></BtnRow>
          <FilePick file={null} label="Choose a CSV file" accept=".csv,text/csv" onPick={async (file) => { if (file) setCsv(await file.text()); }} />
          <Fld label="Answers" htmlFor="sv-i"><Textarea id="sv-i" rows={4} placeholder={`Name,Organisation,${codes.slice(0, 3).join(",")}`} value={csv} onChange={(e) => setCsv(e.target.value)} /></Fld>
          <Btn kind="primary" disabled={pending || !csv.trim()} onClick={doImport}>Import</Btn></div></details>}
    </div>
  );
}
