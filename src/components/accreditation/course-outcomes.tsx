"use client";
import { useEffect, useState, useTransition } from "react";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/field";
import { loadCourse, saveCo, deleteCo, setMapping, setTag, type CourseData } from "@/app/dashboard/accreditation/actions";
import { saveCsv } from "@/components/accreditation/csv";

type Opt = { id: number; label: string };
const BLOOM = ["remember", "understand", "apply", "analyse", "evaluate", "create"];
const levelText = (l: number | null) => (l == null ? "not tagged yet" : l === 0 ? "below level 1" : `level ${l}`);

// One course's outcomes: the COs, how they map to the programme's POs, which tests measure each, and attainment.
// Used by the IQAC on the Accreditation page and by teachers on "Course outcomes".
export function CourseOutcomes({ courses }: { courses: Opt[] }) {
  const [course, setCourse] = useState(courses[0]?.id ?? 0);
  const [data, setData] = useState<CourseData | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [code, setCode] = useState(""); const [stmt, setStmt] = useState(""); const [bloom, setBloom] = useState("");
  const [pending, start] = useTransition();
  const reload = (id = course) => start(async () => {
    const r = await loadCourse(id);
    if (r.ok) setData(r); else { setData(null); setMsg({ ok: false, text: r.error }); }
  });
  useEffect(() => { if (course) reload(course); }, [course]); // eslint-disable-line react-hooks/exhaustive-deps
  const run = (p: Promise<{ ok: boolean; message?: string; error?: string }>) => start(async () => {
    const r = await p;
    setMsg(r.ok ? (r.message ? { ok: true, text: r.message } : null) : { ok: false, text: r.error ?? "Failed." });
    if (r.ok) { const d = await loadCourse(course); if (d.ok) setData(d); }
  });
  if (!courses.length) return <p className="text-[13px] text-ink-500">No courses yet. Courses you teach this year appear here once the office allots them.</p>;
  const label = courses.find((c) => c.id === course)?.label ?? "Course";
  const level = (coId: number, poId: number) => data?.map.find((m) => m.co_id === coId && m.po_id === poId)?.level ?? 0;
  return (
    <div className="space-y-4">
      <label className="block max-w-md text-[13px]">Course
        <Select className="mt-1" value={course} onChange={(e) => { setMsg(null); setCourse(Number(e.target.value)); }}>
          {courses.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
        </Select>
      </label>
      {msg && <p role={msg.ok ? "status" : "alert"} className={`text-[13px] font-medium ${msg.ok ? "text-up" : "text-down"}`}>{msg.text}</p>}
      {data && <>
        <Card>
          <CardHeader title="Course outcomes (CO) and attainment"
            action={data.cos.length > 0 && <Button size="sm" variant="subtle" onClick={() => saveCsv(`CO attainment - ${label}.csv`, ["CO", "Statement", "Bloom level", "Tests tagged", "Students", `Reached ${data.target}%`, "% of students", "Attainment level"],
              data.cos.map((c) => [c.code, c.statement, c.bloom ?? "", c.tests, c.students, c.reached, c.pct ?? "", levelText(c.level)]))}>Download</Button>} />
          <CardBody className="space-y-3 text-[13px]">
            <p className="text-ink-500">A student reaches a CO when they score at least {data.target}% across the tests tagged with it. Level 3 when 70% of students reach it, 2 at 60%, 1 at 50%.</p>
            {data.cos.length === 0 ? <p className="text-ink-500">No course outcomes yet. Add them below (usually 4 to 6 per course).</p> :
              <table className="w-full"><thead><tr className="text-left text-ink-500"><th className="py-1 font-medium">CO</th><th className="py-1 font-medium">Statement</th><th className="py-1 text-right font-medium">Tests</th><th className="py-1 text-right font-medium">Students reaching</th><th className="py-1 font-medium">Attainment</th><th /></tr></thead>
                <tbody>{data.cos.map((c) => <tr key={c.co_id} className="border-t border-hair align-top">
                  <td className="py-1 font-medium">{c.code}</td>
                  <td className="py-1">{c.statement}{c.bloom && <span className="ml-1 text-ink-500">({c.bloom})</span>}</td>
                  <td className="tabular py-1 text-right">{c.tests}</td>
                  <td className="tabular py-1 text-right">{c.students ? `${c.reached} of ${c.students} (${c.pct}%)` : "-"}</td>
                  <td className={`py-1 ${c.level == null ? "text-ink-500" : c.level >= 2 ? "text-up" : "text-down"}`}>{levelText(c.level)}</td>
                  <td className="py-1 text-right"><button type="button" className="text-[12px] text-down hover:underline" disabled={pending} onClick={() => run(deleteCo(c.co_id))}>Remove</button></td>
                </tr>)}</tbody></table>}
            <div className="flex flex-wrap items-end gap-2">
              <label className="w-24">Code<Input className="mt-1" value={code} placeholder="CO1" maxLength={12} onChange={(e) => setCode(e.target.value)} /></label>
              <label className="min-w-[16rem] flex-1">Statement<Input className="mt-1" value={stmt} maxLength={600} placeholder="Students will be able to..." onChange={(e) => setStmt(e.target.value)} /></label>
              <label>Bloom level<Select className="mt-1" value={bloom} onChange={(e) => setBloom(e.target.value)}><option value="">-</option>{BLOOM.map((b) => <option key={b} value={b}>{b}</option>)}</Select></label>
              <Button size="sm" disabled={pending} onClick={() => { run(saveCo(course, code, stmt, bloom || null)); setCode(""); setStmt(""); }}>Add outcome</Button>
            </div>
          </CardBody>
        </Card>

        {data.cos.length > 0 && <Card>
          <CardHeader title="CO–PO mapping" />
          <CardBody className="space-y-4 text-[13px]">
            <p className="text-ink-500">How strongly each CO supports each programme outcome: 1 low, 2 medium, 3 high, blank none.</p>
            {data.programmes.length === 0 && <p className="text-ink-500">This course isn&apos;t in any programme yet.</p>}
            {data.programmes.map((p) => p.pos.length === 0
              ? <p key={p.id} className="text-ink-500">{p.code}: no programme outcomes yet. The IQAC or programme coordinator adds them on the Accreditation page.</p>
              : <div key={p.id} className="overflow-x-auto"><p className="mb-1 font-medium">{p.code}</p>
                <table className="text-[12.5px]"><thead><tr className="text-ink-500"><th className="px-2 py-1 text-left font-medium">CO</th>{p.pos.map((po) => <th key={po.id} className="px-2 py-1 font-medium" title={po.statement}>{po.code}</th>)}</tr></thead>
                  <tbody>{data.cos.map((c) => <tr key={c.co_id} className="border-t border-hair"><td className="px-2 py-1 font-medium">{c.code}</td>
                    {p.pos.map((po) => <td key={po.id} className="px-1 py-1"><select aria-label={`${c.code} to ${po.code}`} className="rounded-sm border border-hair bg-transparent px-1 py-0.5" value={level(c.co_id, po.id)} disabled={pending}
                      onChange={(e) => run(setMapping(c.co_id, po.id, Number(e.target.value)))}><option value={0}>-</option><option value={1}>1</option><option value={2}>2</option><option value={3}>3</option></select></td>)}
                  </tr>)}</tbody></table></div>)}
          </CardBody>
        </Card>}

        {data.cos.length > 0 && <Card>
          <CardHeader title="Which tests measure each CO" />
          <CardBody className="text-[13px]">
            {data.tests.length === 0 ? <p className="text-ink-500">No tests for this course this year yet.</p> :
              <div className="overflow-x-auto"><table className="w-full text-[12.5px]"><thead><tr className="text-left text-ink-500"><th className="py-1 font-medium">Test</th><th className="py-1 font-medium">Section</th><th className="py-1 text-right font-medium">Max</th>{data.cos.map((c) => <th key={c.co_id} className="px-2 py-1 text-center font-medium">{c.code}</th>)}</tr></thead>
                <tbody>{data.tests.map((t) => <tr key={t.id} className="border-t border-hair"><td className="py-1">{t.name}</td><td className="py-1">{t.section}</td><td className="tabular py-1 text-right">{t.max_marks}</td>
                  {data.cos.map((c) => <td key={c.co_id} className="px-2 py-1 text-center"><input type="checkbox" aria-label={`${t.name} measures ${c.code}`} checked={t.cos.includes(c.co_id)} disabled={pending}
                    onChange={(e) => run(setTag(t.id, c.co_id, e.target.checked))} /></td>)}</tr>)}</tbody></table></div>}
          </CardBody>
        </Card>}
      </>}
    </div>
  );
}
