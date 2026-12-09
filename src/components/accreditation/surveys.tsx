"use client";
import { useEffect, useState } from "react";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input, Select, Textarea } from "@/components/ui/field";
import { listSurveys, saveSurvey, setSurveyStatus, deleteSurvey, makeInvites, importResponses, surveyResults, surveyItems,
  type SurveyKind, type SurveyRow, type SurveyResult, type SurveyItem } from "@/app/dashboard/accreditation/obe-actions";
import { saveCsv } from "@/components/accreditation/csv";
import { AlumniSend } from "@/components/linkd/alumni-send";
import { type Msg, Note, useRun, Qr, parseCsv, lv, th } from "@/components/accreditation/obe-ui";

const KIND: Record<SurveyKind, string> = { course_exit: "Course exit", programme_exit: "Programme exit", alumni: "Alumni", employer: "Employer" };
const WHO: Record<SurveyKind, string> = {
  course_exit: "The course's students answer in CampusTwin (Course surveys), anonymously.",
  programme_exit: "Final-year students of the programme answer in CampusTwin, anonymously.",
  alumni: "Alumni have no CampusTwin sign-in: share the public link or QR, or make one single-use link per person. Answers collected elsewhere come in by CSV.",
  employer: "Employers have no CampusTwin sign-in: share the public link or QR, or make one single-use link per person. Answers collected elsewhere come in by CSV.",
};

// Indirect attainment (0491): CO-wise course-exit surveys and PO-wise programme-exit, alumni and employer surveys.
export function Surveys({ scope }: { scope: { course: number } | { programme: number } }) {
  const isCourse = "course" in scope;
  const kinds: SurveyKind[] = isCourse ? ["course_exit"] : ["programme_exit", "alumni", "employer"];
  const [msg, setMsg] = useState<Msg>(null);
  const [rows, setRows] = useState<SurveyRow[]>([]);
  const [sel, setSel] = useState<number | null>(null);
  const [newKind, setNewKind] = useState<SurveyKind>(kinds[0]);
  const [title, setTitle] = useState(""); const [closes, setCloses] = useState(""); const [scale, setScale] = useState("5");
  const refresh = async () => {
    const r = await listSurveys();
    if (r.ok) setRows(r.data.filter((s) => (isCourse ? s.course_id === scope.course : s.programme_id === (scope as { programme: number }).programme)));
    else setMsg({ ok: false, text: r.error });
  };
  const { pending, start, run } = useRun(refresh, setMsg);
  const key = isCourse ? `c${scope.course}` : `p${(scope as { programme: number }).programme}`;
  const [shownKey, setShownKey] = useState(key);
  if (shownKey !== key) { setShownKey(key); setSel(null); }
  useEffect(() => { start(refresh); }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  const create = () => run((async () => {
    const r = await saveSurvey(null, { kind: newKind, ...(isCourse ? { course_id: scope.course } : { programme_id: (scope as { programme: number }).programme }),
      title: title || `${KIND[newKind]} survey`, scale_max: Number(scale), closes_at: closes ? new Date(closes + "T23:59:00").toISOString() : null });
    if (r.ok) { setSel(r.data); setTitle(""); }
    return r;
  })(), "Survey made as a draft. Open it when ready.");
  const current = rows.find((s) => s.id === sel) ?? null;

  return (
    <div className="space-y-4">
      <Note msg={msg} />
      <Card>
        <CardHeader title={isCourse ? "Course-exit survey" : "Programme surveys (exit, alumni, employer)"} />
        <CardBody className="space-y-3 text-[13px]">
          <p className="text-ink-500">Each question asks how well one {isCourse ? "CO" : "PO"} was achieved, on a 1 to {scale} scale. The average, as a share of the top of the scale × 3, is the indirect attainment.</p>
          {rows.length === 0 ? <p className="text-ink-500">No surveys this year yet.</p> :
            <table className="w-full"><thead><tr className="text-ink-500"><th className={th}>Survey</th><th className={th}>Kind</th><th className={th}>Status</th><th className={`${th} text-right`}>Answers</th><th /></tr></thead>
              <tbody>{rows.map((s) => <tr key={s.id} className={`border-t border-hair ${s.id === sel ? "bg-panel" : ""}`}><td className="py-1 pr-2">{s.title}</td><td className="py-1 pr-2">{KIND[s.kind]}</td>
                <td className="py-1 pr-2">{s.status}{s.closes_at ? ` closes ${new Date(s.closes_at).toLocaleDateString("en-IN")}` : ""}</td>
                <td className="tabular py-1 pr-2 text-right">{s.responses}{s.asked != null ? ` (${s.answered} of ${s.asked} asked)` : ""}</td>
                <td className="py-1 text-right"><button type="button" className="text-[12px] text-[#2a5ee0] hover:underline" onClick={() => setSel(s.id === sel ? null : s.id)}>{s.id === sel ? "Close" : "Open"}</button></td></tr>)}</tbody></table>}
          <div className="flex flex-wrap items-end gap-2 border-t border-hair pt-3">
            {kinds.length > 1 && <label>Kind<Select required className="mt-1" value={newKind} onChange={(e) => setNewKind(e.target.value as SurveyKind)}>{kinds.map((k) => <option key={k} value={k}>{KIND[k]}</option>)}</Select></label>}
            <label className="min-w-[14rem] flex-1">Title<Input className="mt-1" value={title} maxLength={160} placeholder={`${KIND[newKind]} survey`} onChange={(e) => setTitle(e.target.value)} /></label>
            <label>Scale<Select required className="mt-1" value={scale} onChange={(e) => setScale(e.target.value)}><option value="3">1 to 3</option><option value="4">1 to 4</option><option value="5">1 to 5</option></Select></label>
            <label>Closes on<Input className="mt-1" type="date" value={closes} onChange={(e) => setCloses(e.target.value)} /></label>
            <Button size="sm" disabled={pending} onClick={create}>New survey</Button>
          </div>
          <p className="text-ink-500">{WHO[newKind]}</p>
        </CardBody>
      </Card>
      {current && <SurveyDetail key={current.id} s={current} onChange={refresh} />}
    </div>
  );
}

function SurveyDetail({ s, onChange }: { s: SurveyRow; onChange: () => Promise<void> }) {
  const [results, setResults] = useState<SurveyResult[]>([]);
  const [items, setItems] = useState<SurveyItem[]>([]);
  const [labels, setLabels] = useState(""); const [csv, setCsv] = useState("");
  const load = async () => {
    const [r, i] = await Promise.all([surveyResults(s.id), surveyItems(s.id)]);
    if (r.ok) setResults(r.data); if (i.ok) setItems(i.data);
  };
  const { msg, setMsg, pending, start, run } = useRun(async () => { await onChange(); await load(); });
  useEffect(() => { start(load); }, [s.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const publicKind = s.kind === "alumni" || s.kind === "employer";
  const origin = typeof window !== "undefined" ? window.location.origin : "";
  const link = s.link_token ? `${origin}/survey/${s.link_token}` : null;
  const code = (prompt: string) => prompt.split(":")[0].trim();
  const makeLinks = () => run((async () => {
    const r = await makeInvites(s.id, labels.split(/\r?\n/).filter((l) => l.trim()));
    if (r.ok) { saveCsv(`Invite links - ${s.title}.csv`, ["Sent to", "Link (single use)"], r.data.map((x) => [x.label ?? "", `${origin}/survey/${x.token}`])); setLabels(""); }
    return r;
  })(), "Links made and downloaded as a CSV. Each works once.");
  // CSV: optional name and organisation columns, then one column per outcome code (PO1, PSO1 or CO1)
  const doImport = () => {
    const rows = parseCsv(csv);
    if (rows.length < 2) { setMsg({ ok: false, text: "Paste the header row and at least one answer row." }); return; }
    const head = rows[0].map((h) => h.toUpperCase());
    const nameCol = head.findIndex((h) => /^NAME/.test(h)); const orgCol = head.findIndex((h) => /^(ORG|COMPANY|EMPLOYER)/.test(h));
    const cols = items.map((it) => ({ id: it.id, col: head.indexOf(code(it.prompt).toUpperCase()) })).filter((c) => c.col >= 0);
    if (!cols.length) { setMsg({ ok: false, text: `No column matches the outcome codes (${items.map((i) => code(i.prompt)).join(", ")}).` }); return; }
    const out = rows.slice(1).map((r) => ({ name: nameCol >= 0 ? r[nameCol] : undefined, organisation: orgCol >= 0 ? r[orgCol] : undefined,
      ratings: Object.fromEntries(cols.map((c) => { const v = r[c.col]; return [String(c.id), v === "" || v == null ? null : Number.isFinite(Number(v)) ? Number(v) : (v as unknown as number)]; })) }));
    run((async () => { const r = await importResponses(s.id, out); if (r.ok) setCsv(""); return r; })(), `Imported ${out.length} answer${out.length > 1 ? "s" : ""}.`);
  };

  return (
    <Card>
      <CardHeader title={s.title} action={s.can_edit && <div className="flex flex-wrap gap-2">
        {s.status !== "open" && <Button size="sm" disabled={pending} onClick={() => run(setSurveyStatus(s.id, "open"), s.kind === "course_exit" || s.kind === "programme_exit" ? "Open. Students are told in the app." : "Open. Share the link below.")}>Open</Button>}
        {s.status === "open" && <Button size="sm" variant="subtle" disabled={pending} onClick={() => run(setSurveyStatus(s.id, "closed"), "Closed.")}>Close</Button>}
        {s.status === "draft" && <Button size="sm" variant="ghost" disabled={pending} onClick={() => run(saveSurvey(s.id, { title: s.title, closes_at: s.closes_at }), "Questions refreshed from the outcomes.")}>Refresh questions</Button>}
        <Button size="sm" variant="ghost" disabled={pending} onClick={() => { if (confirm("Remove this survey and its answers?")) run(deleteSurvey(s.id), "Removed."); }}>Remove</Button>
      </div>} />
      <CardBody className="space-y-4 text-[13px]">
        <Note msg={msg} />
        <p className="text-ink-500">{WHO[s.kind]}</p>
        {publicKind && s.can_edit && <div className="space-y-3 rounded-sm border border-hair p-3">
          {link ? <div className="flex flex-wrap items-start gap-4">
            <Qr text={link} />
            <div className="min-w-0 flex-1 space-y-2">
              <p className="font-medium">Public link (anyone with it can answer; 5 answers an hour from one address)</p>
              <p className="break-all tabular text-ink-700">{link}</p>
              <Button size="sm" variant="subtle" onClick={() => { navigator.clipboard?.writeText(link); setMsg({ ok: true, text: "Link copied." }); }}>Copy link</Button>
              <p className="text-ink-500">{s.invites} single-use link{s.invites === 1 ? "" : "s"} made, {s.invites_used} used.</p>
            </div>
          </div> : <p className="text-ink-500">Open the survey to get its public link and QR.</p>}
          <label className="block">Single-use links: one name or address per line (kept only to know who was sent which link)
            <Textarea required className="mt-1" rows={3} value={labels} onChange={(e) => setLabels(e.target.value)} placeholder={"Alumnus, batch 2022\nHR, Acme Ltd"} /></label>
          <Button size="sm" variant="subtle" disabled={pending || !labels.trim()} onClick={makeLinks}>Make links (CSV)</Button>
          {s.kind === "alumni" && <AlumniSend survey={s.id} open={s.status === "open"} />}
        </div>}
        {s.can_edit && <details><summary className="cursor-pointer text-[#2a5ee0]">Import answers collected elsewhere (Google Forms, paper)</summary>
          <div className="mt-2 space-y-2">
            <p className="text-ink-500">A CSV with a header row: optional Name and Organisation columns, then one column per outcome code ({items.map((i) => code(i.prompt)).join(", ")}) with ratings 1 to {s.scale_max}. Blank cells are skipped.</p>
            <Button size="sm" variant="ghost" onClick={() => saveCsv(`Template - ${s.title}.csv`, ["Name", "Organisation", ...items.map((i) => code(i.prompt))], [])}>Download template</Button>
            <Textarea required rows={4} value={csv} onChange={(e) => setCsv(e.target.value)} placeholder={`Name,Organisation,${items.slice(0, 3).map((i) => code(i.prompt)).join(",")}`} />
            <input type="file" accept=".csv,text/csv" className="text-[12px]" onChange={async (e) => { const f = e.target.files?.[0]; if (f) setCsv(await f.text()); }} />
            <div><Button size="sm" disabled={pending || !csv.trim()} onClick={doImport}>Import</Button></div>
          </div></details>}
        <div className="overflow-x-auto">
          <table className="w-full"><thead><tr className="text-ink-500"><th className={th}>Outcome</th><th className={`${th} text-right`}>Answers</th><th className={`${th} text-right`}>Average</th><th className={`${th} text-right`}>Level (0-3)</th><th className={th}>Spread 1 → {s.scale_max}</th></tr></thead>
            <tbody>{results.map((r) => <tr key={r.item_id} className="border-t border-hair align-top"><td className="py-1 pr-2">{r.prompt}</td><td className="tabular py-1 pr-2 text-right">{r.answers}</td>
              <td className="tabular py-1 pr-2 text-right">{lv(r.average)}</td><td className="tabular py-1 pr-2 text-right">{lv(r.level)}</td>
              <td className="tabular py-1 text-ink-500">{r.answers ? r.spread.join(" ") : "-"}</td></tr>)}</tbody></table>
        </div>
        {results.length > 0 && <Button size="sm" variant="subtle" onClick={() => saveCsv(`Survey results - ${s.title}.csv`, ["Outcome", "Answers", "Average", "Level (0-3)", ...Array.from({ length: s.scale_max }, (_, i) => `Rated ${i + 1}`)],
          results.map((r) => [r.prompt, r.answers, r.average ?? "", r.level ?? "", ...r.spread]))}>Download results</Button>}
      </CardBody>
    </Card>
  );
}
