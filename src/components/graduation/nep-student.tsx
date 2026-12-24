"use client";
// A student's NEP options (0956): minor, honours, leaving with an award and coming back, one row each; applying is in the side
// panel. Shown only when the programme switched something on (or the student holds an exit award).
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Field, Input, Select } from "@/components/ui/field";
import { Btn, Note } from "@/ui/parts";
import { Choices, Icon, Sign, StateButton } from "@/ui/kit";
import { FactBlocks, Facts, Records, type RecordRow } from "@/components/student/record-list";
import { day, num, NEP_KIND } from "@/components/graduation/bits";
import { nepApply, nepWithdraw, type NepStatus, type NepRequest } from "@/app/dashboard/graduation/nep-actions";

type Req = NonNullable<NepStatus["requests"]>[number];
const good = (words: string) => <span className="kc-word"><Sign kind="ok" size={18} />{words}</span>;
const Line = ({ children }: { children: React.ReactNode }) => <p className="text-[14px] text-ink-900">{children}</p>;

export function NepStudent({ s }: { s: NepStatus }) {
  const set = s.setting;
  const waiting = (kinds: NepRequest["kind"][]) => (s.requests ?? []).find((r) => r.status === "pending" && kinds.includes(r.kind));
  const openAward = (s.awards ?? []).find((a) => !a.reentered_at);
  const rows: RecordRow[] = [];
  const add = (id: string, name: string, stands: React.ReactNode, status: React.ReactNode, body: React.ReactNode) => rows.push({ id, name, cells: [name, stands, <span key="s">{status}</span>], body });
  const asked = (r: Req | undefined) => r && <span className="kc-word"><Icon name="clock" size={18} />Waiting for a decision</span>;

  if (set?.minor_on) {
    const w = waiting(["minor"]), m = s.minor;
    add("minor", "Minor", m ? `${m.name}, ${num(m.earned)} of ${num(m.required)} credits` : `None yet. From semester ${set.minor_from_semester}, ${num(set.minor_credits)} credits`, asked(w) ?? (m ? (m.earned >= m.required ? good("Met") : "In progress") : "Not chosen"), (
      <>
        {m ? <Facts facts={[["Minor", m.name], ["Credits", `${num(m.earned)} of ${num(m.required)}`]]} /> : <Line>Choose one from semester {set.minor_from_semester}: {num(set.minor_credits)} credits of another department&apos;s courses.</Line>}
        {w ? <Waiting r={w} /> : <MinorForm minors={(s.minors ?? []).filter((x) => x.id !== m?.id)} change={!!m} />}
      </>
    ));
  }
  if (set?.honours_on || set?.research_on) {
    const w = waiting(["honours", "research"]);
    const need = `After semester ${set.gate_semester} results`;
    add("honours", "Honours", s.track ? "" : need, asked(w) ?? (s.track ? good(s.track === "research" ? "With research, approved" : "Approved") : "Not applied"), (
      <>
        <Facts facts={[["Apply", !s.track && need], ["Honours", set.honours_on && set.honours_min_cgpa != null && `CGPA of ${set.honours_min_cgpa}`], ["With research", set.research_on && `CGPA of ${set.research_min_cgpa} and ${num(set.research_credits)} research project credits`], [`CGPA after semester ${set.gate_semester}`, s.gate_cgpa]]} />
        {w ? <Waiting r={w} /> : s.track !== "research" && <TrackForm honours={!!set.honours_on && !s.track} research={!!set.research_on} />}
      </>
    ));
  }
  if (set?.exits_on && !openAward) {
    const w = waiting(["exit"]), ready = (s.exits ?? []).filter((e) => !e.reasons.length);
    add("exit", "Leave with an award", ready.length ? `You qualify after year ${ready.map((e) => e.year_no).join(", ")}` : "You do not qualify yet", asked(w) ?? "Not asked", (
      <>
        {(s.exits ?? []).map((e) => <Facts key={e.year_no} facts={[["After year", e.year_no], ["Award", e.title], ["Credits", num(e.min_credits)], ["Exit course", e.exit_course], ["You", e.reasons.length ? `Not yet: ${e.reasons.join("; ")}` : good("You qualify")]]} />)}
        {w ? <Waiting r={w} /> : ready.length > 0 && <ExitForm years={ready.map((e) => e.year_no)} />}
      </>
    ));
  }
  for (const a of s.awards ?? []) {
    const w = a === openAward ? waiting(["reentry"]) : undefined;
    add(`a${a.id}`, a.title, a.reentered_at ? `Came back ${day(a.reentered_at)}` : a.reentry_until ? `You may come back until ${day(a.reentry_until)}` : "", asked(w) ?? "Award given", (
      <>
        <Facts facts={[["Credits", num(a.credits)], ["Given on", day(a.awarded_on)], ["Came back", a.reentered_at && day(a.reentered_at)], ["Come back until", !a.reentered_at && a.reentry_until && day(a.reentry_until)]]} />
        {a === openAward && (w ? <Waiting r={w} /> : <Send label="Ask to come back" run={() => nepApply("reentry", {})} />)}
      </>
    ));
  }
  const past = (s.requests ?? []).filter((r) => r.status !== "pending");
  const what = (r: Req) => `${NEP_KIND[r.kind]}${r.minor ? `, ${r.minor}` : ""}${r.exit_year ? `, after year ${r.exit_year}` : ""}`;
  const answer = (r: Req) => (r.status === "approved" ? good("Approved") : r.status === "rejected" ? <span className="kc-word"><Sign kind="no" size={18} />Not approved</span> : "Withdrawn");
  return (
    <section>
      <h2 className="t-h2 mb-3 text-ink-900">Minor, honours and exits</h2>
      <FactBlocks facts={[["You qualify now for", s.qualifies ?? "No award yet"], ["On completing the programme", s.full?.title]]} />
      <div className="space-y-9">
        {rows.length > 0 && <Records label="Minor, honours and exits" columns={[{ label: "Option", width: "26%" }, { label: "Where it stands" }, { label: "Status", width: "26%" }]} rows={rows} />}
        {past.length > 0 && (
          <Records label="Earlier requests" title="Earlier requests" columns={[{ label: "Request" }, { label: "Sent", width: "18%" }, { label: "Answer", width: "26%" }]}
            rows={past.map((r) => ({ id: r.id, name: what(r), cells: [what(r), day(r.created_at), <span key="a">{answer(r)}</span>], body: <Facts facts={[["Sent", day(r.created_at)], ["Answer", answer(r)], ["Answered", r.decided_at && day(r.decided_at)], ["Reason", r.decision_note], ["My note", r.note]]} /> }))} />
        )}
      </div>
    </section>
  );
}

function useSend() {
  const router = useRouter();
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  const send = (f: () => Promise<{ ok: true; message?: string } | { ok: false; error: string }>) => start(async () => { const r = await f(); setMsg(r.ok ? { ok: true, text: r.message ?? "Sent." } : { ok: false, text: r.error }); if (r.ok) router.refresh(); });
  return { pending, send, note: msg && <Note ok={msg.ok}>{msg.text}</Note> };
}

function Send({ label, run }: { label: string; run: Parameters<ReturnType<typeof useSend>["send"]>[0] }) {
  const { pending, send, note } = useSend();
  return <div className="space-y-3"><StateButton type="button" state={pending ? "working" : "ready"} ready={label} working="Sending" done="Sent" onClick={() => send(run)} />{note}</div>;
}

function Waiting({ r }: { r: Req }) {
  const { pending, send, note } = useSend();
  return <div className="space-y-3"><Line>{NEP_KIND[r.kind]}{r.minor ? ` (${r.minor})` : ""}{r.exit_year ? ` after year ${r.exit_year}` : ""}: waiting for a decision since {day(r.created_at)}.</Line><Btn kind="danger" disabled={pending} onClick={() => send(() => nepWithdraw(r.id))}>Withdraw</Btn>{note}</div>;
}

function MinorForm({ minors, change }: { minors: NonNullable<NepStatus["minors"]>; change: boolean }) {
  const { pending, send, note } = useSend();
  const [id, setId] = useState(0);
  const [why, setWhy] = useState("");
  const pick = minors.find((m) => m.id === id);
  if (!minors.length) return null;
  return (
    <form className="space-y-5" onSubmit={(e) => { e.preventDefault(); if (id) send(() => nepApply("minor", { minorId: id, note: why })); }}>
      <Field label={change ? "Change to" : "Minor"} htmlFor="ne-minor" hint={pick?.courses?.length ? `Courses: ${pick.courses.join(", ")}` : undefined}>
        <Select id="ne-minor" required value={id || ""} onChange={(e) => setId(Number(e.target.value))}><option value="" disabled>Choose</option>{minors.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</Select>
      </Field>
      <Field label="Note" htmlFor="ne-note"><Input id="ne-note" value={why} onChange={(e) => setWhy(e.target.value)} /></Field>
      <StateButton type="submit" state={pending ? "working" : "ready"} ready="Apply" working="Sending" done="Sent" />
      {note}
    </form>
  );
}

function TrackForm({ honours, research }: { honours: boolean; research: boolean }) {
  const { pending, send, note } = useSend();
  const [track, setTrack] = useState<"honours" | "research">(honours ? "honours" : "research");
  const [why, setWhy] = useState("");
  if (!honours && !research) return null;
  return (
    <form className="space-y-5" onSubmit={(e) => { e.preventDefault(); send(() => nepApply(track, { note: why })); }}>
      {honours && research && <Field label="Apply for"><Choices label="Apply for" options={[{ value: "honours", label: "Honours" }, { value: "research", label: "Honours with research" }]} value={track} onChange={(v) => setTrack(v[0] as "honours" | "research")} /></Field>}
      <Field label="Note" htmlFor="ne-note"><Input id="ne-note" value={why} onChange={(e) => setWhy(e.target.value)} /></Field>
      <StateButton type="submit" state={pending ? "working" : "ready"} ready={track === "research" ? "Apply for honours with research" : "Apply for honours"} working="Sending" done="Sent" />
      {note}
    </form>
  );
}

function ExitForm({ years }: { years: number[] }) {
  const { pending, send, note } = useSend();
  const [year, setYear] = useState(years[years.length - 1] ?? 0);
  const [why, setWhy] = useState("");
  return (
    <form className="space-y-5" onSubmit={(e) => { e.preventDefault(); send(() => nepApply("exit", { exitYear: year, note: why })); }}>
      <Field label="Leave after year"><Choices label="Leave after year" options={years.map((y) => ({ value: String(y), label: `Year ${y}` }))} value={String(year)} onChange={(v) => setYear(Number(v[0]))} /></Field>
      <Field label="Why" htmlFor="ne-why"><Input id="ne-why" value={why} onChange={(e) => setWhy(e.target.value)} placeholder="A job, family, another course" /></Field>
      <StateButton type="submit" state={pending ? "working" : "ready"} ready="Ask to leave with the award" working="Sending" done="Sent" />
      {note}
    </form>
  );
}
