"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/field";
import { Note, StatusDot, day, num, NEP_KIND } from "@/components/graduation/bits";
import { nepApply, nepWithdraw, type NepStatus, type NepRequest } from "@/app/dashboard/graduation/nep-actions";

type Res = { ok: true; message?: string } | { ok: false; error: string };
const Req = () => <span data-req className="text-down" aria-hidden> *</span>;

// A student's NEP options (0956): the award they qualify for now, minor, honours, exit with an award, coming back.
// Shown only when their programme switched something on (or they hold an exit award).
export function NepStudent({ s }: { s: NepStatus }) {
  const router = useRouter();
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  const act = (f: () => Promise<Res>) => start(async () => { const r = await f(); setMsg(r.ok ? { ok: true, text: r.message ?? "Sent." } : { ok: false, text: r.error }); if (r.ok) router.refresh(); });
  const set = s.setting;
  const waiting = (kinds: NepRequest["kind"][]) => (s.requests ?? []).find((r) => r.status === "pending" && kinds.includes(r.kind));
  const openAward = (s.awards ?? []).find((a) => !a.reentered_at);

  return (
    <Card>
      <CardHeader title="Minor, honours and exits" />
      <CardBody className="space-y-4 text-[13.5px]">
        <dl className="grid gap-x-6 gap-y-1 sm:grid-cols-2">
          <dt className="text-ink-500">You qualify now for</dt><dd className="font-medium">{s.qualifies ?? "No award yet"}</dd>
          {s.full?.title && <><dt className="text-ink-500">On completing the programme</dt><dd>{s.full.title}</dd></>}
          {s.gate_cgpa != null && <><dt className="text-ink-500">CGPA after semester {set?.gate_semester}</dt><dd>{s.gate_cgpa}</dd></>}
        </dl>

        {set?.minor_on && (
          <Section title="Minor">
            {s.minor ? <p>Minor in <span className="font-medium">{s.minor.name}</span>: {num(s.minor.earned)} of {num(s.minor.required)} credits{s.minor.earned >= s.minor.required ? <StatusDot tone="ok" className="ml-2">Met</StatusDot> : null}</p>
              : <p className="text-ink-500">No minor yet. Choose one from semester {set.minor_from_semester}: {num(set.minor_credits)} credits of another department&apos;s courses.</p>}
            {waiting(["minor"]) ? <Waiting r={waiting(["minor"])!} pending={pending} onWithdraw={(id) => act(() => nepWithdraw(id))} />
              : (s.minors ?? []).length > 0 && <MinorApply minors={s.minors ?? []} current={s.minor?.id ?? null} pending={pending} onApply={(id, note) => act(() => nepApply("minor", { minorId: id, note }))} />}
          </Section>
        )}

        {(set?.honours_on || set?.research_on) && (
          <Section title="Honours">
            {s.track ? <p><StatusDot tone="ok">{s.track === "research" ? "Honours with research approved" : "Honours approved"}</StatusDot></p>
              : <p className="text-ink-500">Apply after your semester {set.gate_semester} results.
                  {set.honours_min_cgpa != null ? ` Honours needs a CGPA of ${set.honours_min_cgpa}.` : ""}{set.research_on ? ` Honours with research needs ${set.research_min_cgpa} and ${num(set.research_credits)} research project credits.` : ""}</p>}
            {waiting(["honours", "research"]) ? <Waiting r={waiting(["honours", "research"])!} pending={pending} onWithdraw={(id) => act(() => nepWithdraw(id))} />
              : s.track !== "research" && <TrackApply honours={!!set.honours_on && !s.track} research={!!set.research_on} pending={pending} onApply={(k, note) => act(() => nepApply(k, { note }))} />}
          </Section>
        )}

        {set?.exits_on && !openAward && (
          <Section title="Leave with an award">
            {(s.exits ?? []).map((e) => (
              <div key={e.year_no} className="flex flex-wrap items-center justify-between gap-2 border-b border-hair pb-2">
                <span>After year {e.year_no}: <span className="font-medium">{e.title}</span>, {num(e.min_credits)} credits{e.exit_course ? `, exit course ${e.exit_course}` : ""}</span>
                {e.reasons.length ? <span className="text-ink-500">Not yet: {e.reasons.join("; ")}</span> : <StatusDot tone="ok">You qualify</StatusDot>}
              </div>
            ))}
            {waiting(["exit"]) ? <Waiting r={waiting(["exit"])!} pending={pending} onWithdraw={(id) => act(() => nepWithdraw(id))} />
              : (s.exits ?? []).some((e) => !e.reasons.length) && <ExitApply years={(s.exits ?? []).filter((e) => !e.reasons.length).map((e) => e.year_no)} pending={pending} onApply={(y, note) => act(() => nepApply("exit", { exitYear: y, note }))} />}
          </Section>
        )}

        {(s.awards ?? []).length > 0 && (
          <Section title="Your exit awards">
            {(s.awards ?? []).map((a) => (
              <p key={a.id}>{a.title}, {num(a.credits)} credits, {day(a.awarded_on)}{a.reentered_at ? `. Came back ${day(a.reentered_at)}` : a.reentry_until ? `. You may come back until ${day(a.reentry_until)}` : ""}</p>
            ))}
            {openAward && (waiting(["reentry"]) ? <Waiting r={waiting(["reentry"])!} pending={pending} onWithdraw={(id) => act(() => nepWithdraw(id))} />
              : <Button size="sm" variant="subtle" disabled={pending} onClick={() => act(() => nepApply("reentry", {}))}>Ask to come back</Button>)}
          </Section>
        )}

        {(s.requests ?? []).some((r) => r.status !== "pending") && (
          <Section title="Earlier requests">
            {(s.requests ?? []).filter((r) => r.status !== "pending").map((r) => (
              <p key={r.id}>{NEP_KIND[r.kind]}{r.minor ? ` (${r.minor})` : ""}{r.exit_year ? ` after year ${r.exit_year}` : ""}:{" "}
                <StatusDot tone={r.status === "approved" ? "ok" : r.status === "rejected" ? "bad" : "none"}>{r.status === "approved" ? "Approved" : r.status === "rejected" ? "Not approved" : "Withdrawn"}</StatusDot>
                {r.decision_note ? <span className="text-ink-500"> {r.decision_note}</span> : null}</p>
            ))}
          </Section>
        )}
        {msg && <p role={msg.ok ? "status" : "alert"} className={msg.ok ? "text-[13px] text-up" : "text-[13px] text-down"}>{msg.text}</p>}
      </CardBody>
    </Card>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return <section className="space-y-2 border-t border-hair pt-3"><h3 className="text-[14px] font-semibold text-ink-900">{title}</h3>{children}</section>;
}

function Waiting({ r, pending, onWithdraw }: { r: NonNullable<NepStatus["requests"]>[number]; pending: boolean; onWithdraw: (id: number) => void }) {
  return (
    <Note tone="warn">{NEP_KIND[r.kind]}{r.minor ? ` (${r.minor})` : ""}{r.exit_year ? ` after year ${r.exit_year}` : ""}: waiting for a decision since {day(r.created_at)}.{" "}
      <button className="underline" disabled={pending} onClick={() => onWithdraw(r.id)}>Withdraw</button></Note>
  );
}

function MinorApply({ minors, current, pending, onApply }: { minors: NonNullable<NepStatus["minors"]>; current: number | null; pending: boolean; onApply: (id: number, note: string) => void }) {
  const list = minors.filter((m) => m.id !== current);
  const [id, setId] = useState(0);
  const [note, setNote] = useState("");
  const pick = list.find((m) => m.id === id);
  if (!list.length) return null;
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-end gap-2">
        <label className="block w-64"><span className="t-label mb-1.5 block">{current ? "Change to" : "Minor"}<Req /></span>
          <Select required value={id} onChange={(e) => setId(Number(e.target.value))}><option value={0}>Choose</option>{list.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</Select></label>
        <label className="block w-64"><span className="t-label mb-1.5 block">Note</span><Input value={note} onChange={(e) => setNote(e.target.value)} /></label>
        <Button size="sm" disabled={pending || !id} onClick={() => onApply(id, note)}>Apply</Button>
      </div>
      {pick?.courses?.length ? <p className="text-[12px] text-ink-500">Courses: {pick.courses.join(", ")}</p> : null}
    </div>
  );
}

function TrackApply({ honours, research, pending, onApply }: { honours: boolean; research: boolean; pending: boolean; onApply: (k: "honours" | "research", note: string) => void }) {
  const [note, setNote] = useState("");
  if (!honours && !research) return null;
  return (
    <div className="flex flex-wrap items-end gap-2">
      <label className="block w-64"><span className="t-label mb-1.5 block">Note</span><Input value={note} onChange={(e) => setNote(e.target.value)} /></label>
      {honours && <Button size="sm" variant="subtle" disabled={pending} onClick={() => onApply("honours", note)}>Apply for honours</Button>}
      {research && <Button size="sm" disabled={pending} onClick={() => onApply("research", note)}>Apply for honours with research</Button>}
    </div>
  );
}

function ExitApply({ years, pending, onApply }: { years: number[]; pending: boolean; onApply: (year: number, note: string) => void }) {
  const [year, setYear] = useState(years[years.length - 1] ?? 0);
  const [note, setNote] = useState("");
  return (
    <div className="flex flex-wrap items-end gap-2">
      <label className="block w-40"><span className="t-label mb-1.5 block">Leave after year<Req /></span>
        <Select required value={year} onChange={(e) => setYear(Number(e.target.value))}>{years.map((y) => <option key={y} value={y}>{y}</option>)}</Select></label>
      <label className="block w-64"><span className="t-label mb-1.5 block">Why</span><Input value={note} onChange={(e) => setNote(e.target.value)} placeholder="A job, family, another course" /></label>
      <Button size="sm" variant="subtle" disabled={pending || !year} onClick={() => onApply(year, note)}>Ask to leave with the award</Button>
    </div>
  );
}
