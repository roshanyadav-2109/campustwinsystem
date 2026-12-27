"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { Btn, Filter, FilterBar, Input } from "@/ui/parts";
import { Field, Select } from "@/components/ui/field";
import { FactsTable, Icon, Insight, InsightRow, OpenButton, SidePanel } from "@/ui/kit";
import { FactBlocks, None, usePanelOpen } from "@/components/student/record-list";
import { Line, Notice, State, useAct } from "@/components/student/records";
import { LiveSwitch, SaveBar, SettingRow, SettingRows, SettingsHead, useDraft, Views } from "./kit";
import { istLong, istShort } from "@/lib/ist";
import { logDownload } from "@/lib/access-log-client";

export type AccessMe = {
  can_view: boolean; can_configure: boolean; can_reveal: boolean; central: boolean;
  campuses: { id: number; name: string }[];
  settings: { office_can_view: boolean; reveal_allowed: boolean; keep_changes_months: number; keep_views_months: number };
};
type Row = {
  id: number; at: string; school_id: number; campus: string; actor_id: string | null; actor_name: string | null; actor_role: string | null;
  kind: string; action: string | null; entity: string | null; entity_id: string | null; label: string | null;
  diff: Record<string, [string | null, string | null]> | null; detail: Record<string, unknown> | null;
  email: string | null; ip: string | null; ua: string | null; country: string | null; ok: boolean; masked: boolean; device?: string | null;
};
type Person = { id: string; name: string | null; role: string | null };
type Insights = {
  days: number; total: number; sign_ins: number; failed: number; exports: number; refused: number; odd_hours: number; sensitive: number; after_publish: number;
  most_active: { actor_id: string; name: string; role: string; n: number }[];
  odd_people: { actor_id: string; name: string; n: number }[];
  exporters: { actor_id: string; name: string; n: number }[];
  sensitive_people: { actor_id: string; name: string; role: string; n: number }[];
  by_role: { role: string; n: number; people: number }[];
  failed_bursts: { who: string; n: number; last_at: string }[];
};

const KIND: Record<string, string> = {
  sign_in: "Signed in", sign_in_failed: "Sign-in failed", sign_out: "Signed out", change: "Changed", export: "Downloaded", download: "Downloaded file", view: "Viewed", refused: "Refused", reveal: "Saw hidden values",
};
const BAD = ["sign_in_failed", "refused", "reveal"];
const kindOf = (r: Row, full?: boolean) => <State kind={BAD.includes(r.kind) ? "act" : "word"} word={KIND[r.kind] ?? r.kind} full={full} />;
const whoIs = (r: Row) => r.actor_id ? r.actor_name ?? "Unknown" : r.actor_name === "Eternity or system" ? "System" : r.actor_name ?? r.email ?? "Unknown";
const ROLE: Record<string, string> = { staff: "Staff", guardian: "Parent", student: "Student", owner: "Eternity" };
const PAGE = 50;
const istStart = (d: string) => (d ? new Date(`${d}T00:00:00+05:30`).toISOString() : null);
const istEnd = (d: string) => (d ? new Date(new Date(`${d}T00:00:00+05:30`).getTime() + 86_400_000).toISOString() : null);

export function AccessLog({ me }: { me: AccessMe }) {
  const db = useMemo(() => createClient(), []);
  const [campus, setCampus] = useState<number | null>(null);
  const [days, setDays] = useState(7);
  const [insights, setInsights] = useState<Insights | null>(null);
  const [people, setPeople] = useState<Person[]>([]);
  const [entities, setEntities] = useState<string[]>([]);
  const [f, setF] = useState({ actor: "", role: "", kind: "", entity: "", q: "", from: "", to: "" });
  const [rows, setRows] = useState<Row[]>([]);
  const [more, setMore] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [open, setOpen] = usePanelOpen<Row>(null);

  const args = useCallback((before?: Row, limit = PAGE) => ({
    p_school: campus, p_actor: f.actor || null, p_role: f.role || null, p_kind: f.kind || null, p_entity: f.entity || null,
    p_q: f.q.trim() || null, p_from: istStart(f.from), p_to: istEnd(f.to),
    p_before_at: before?.at ?? null, p_before_id: before?.id ?? null, p_limit: limit,
  }), [campus, f]);

  const load = useCallback(async (append: boolean, before?: Row) => {
    setBusy(true); setErr(null);
    const { data, error } = await db.rpc("access_events" as never, args(before) as never);
    setBusy(false);
    if (error) { setErr("Could not load the log. Try again."); return; }
    const got = (data ?? []) as unknown as Row[];
    setRows((r) => (append ? [...r, ...got] : got));
    setMore(got.length === PAGE);
  }, [db, args]);

  // short pause so typing in the search box asks once
  useEffect(() => { const t = setTimeout(() => void load(false), 250); return () => clearTimeout(t); }, [load]);
  useEffect(() => {
    void db.rpc("access_insights" as never, { p_school: campus, p_days: days } as never).then(({ data }) => setInsights((data as unknown as Insights) ?? null));
  }, [db, campus, days]);
  useEffect(() => {
    void db.rpc("access_facets" as never, { p_school: campus } as never).then(({ data }) => {
      const d = (data ?? {}) as { people?: Person[]; entities?: string[] };
      setPeople(d.people ?? []); setEntities((d.entities ?? []).filter(Boolean).sort());
    });
  }, [db, campus]);

  const set = (k: keyof typeof f, v: string) => setF((x) => ({ ...x, [k]: v }));
  // the person picked (from the list, or from a row of someone not active when the list loaded)
  const person: Person | null = !f.actor ? null : people.find((p) => p.id === f.actor)
    ?? { id: f.actor, name: rows.find((r) => r.actor_id === f.actor)?.actor_name ?? null, role: null };

  async function csv() {
    setBusy(true);
    const { data } = await db.rpc("access_events" as never, args(undefined, 5000) as never);
    setBusy(false);
    const all = (data ?? []) as unknown as Row[];
    const esc = (v: unknown) => { let s = v == null ? "" : String(v); if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`; return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
    const head = ["When (India time)", "Campus", "Person", "Role", "Action", "Record", "Details", "Changes", "Email tried", "IP", "Browser", "Country", "Device name"];
    const lines = all.map((r) => [istLong(r.at), r.campus, r.actor_name, ROLE[r.actor_role ?? ""] ?? r.actor_role, KIND[r.kind] ?? r.kind, r.entity, r.label,
      r.diff ? Object.entries(r.diff).map(([k, [a, b]]) => `${k}: ${a ?? "—"} → ${b ?? "—"}`).join("; ") : "", r.email, r.ip, r.ua, r.country, r.device].map(esc).join(","));
    const name = `access-log-${new Date().toISOString().slice(0, 10)}.csv`;
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob(["﻿" + [head.join(","), ...lines].join("\r\n")], { type: "text/csv;charset=utf-8" }));
    a.download = name; a.click(); URL.revokeObjectURL(a.href);
    logDownload("Access log", name, { rows: all.length });
  }

  const FRESH = { actor: "", role: "", kind: "", entity: "", q: "", from: "", to: "" };
  const changed = JSON.stringify(f) !== JSON.stringify(FRESH);
  const central = me.central && campus === -1;
  const list = (
    <>
      {insights && (
        <InsightRow>
          <Insight title="Failed sign-ins" figure={insights.failed} bad={insights.failed > 0} word={`/${insights.sign_ins + insights.failed} tries`} />
          <Insight title="Late at night" figure={insights.odd_hours} bad={insights.odd_hours > 0} word="10 pm to 6 am" />
          <Insight title="Marks changed after results" figure={insights.after_publish} bad={insights.after_publish > 0} />
          <Insight title="Pages refused" figure={insights.refused} bad={insights.refused > 5} />
        </InsightRow>
      )}
      <FilterBar clear={changed ? () => setF(FRESH) : null}>
        <Input type="search" aria-label="Name, record or email" placeholder="Name, record or email" value={f.q} onChange={(e) => set("q", e.target.value)} className="h-9 max-sm:w-full sm:w-52!" />
        <Filter label="Person" value={f.actor} changed={!!f.actor} onChange={(v) => set("actor", v)}
          options={[{ value: "", label: "Everyone" }, ...(person && !people.some((p) => p.id === person.id) ? [{ value: person.id, label: person.name ?? "Unknown" }] : []), ...people.map((p) => ({ value: p.id, label: p.name ?? "Unknown" }))]} />
        <Filter label="Role" value={f.role} changed={!!f.role} onChange={(v) => set("role", v)} options={[{ value: "", label: "All" }, { value: "staff", label: "Staff" }, { value: "guardian", label: "Parents" }, { value: "student", label: "Students" }]} />
        <Filter label="Did" value={f.kind} changed={!!f.kind} onChange={(v) => set("kind", v)} options={[{ value: "", label: "Anything" }, { value: "sign_ins", label: "Signed in or out" }, ...Object.entries(KIND).map(([value, label]) => ({ value, label }))]} />
        <Filter label="Record" value={f.entity} changed={!!f.entity} onChange={(v) => set("entity", v)} options={[{ value: "", label: "All" }, ...entities.map((x) => ({ value: x, label: x }))]} />
        <label className="flex items-center gap-2 text-[13.5px]">From<Input type="date" aria-label="From" max={f.to || undefined} value={f.from} onChange={(e) => set("from", e.target.value)} className="h-9 w-40!" /></label>
        <label className="flex items-center gap-2 text-[13.5px]">to<Input type="date" aria-label="To" min={f.from || undefined} value={f.to} onChange={(e) => set("to", e.target.value)} className="h-9 w-40!" /></label>
      </FilterBar>
      {err && <Line bad>{err}</Line>}
      {rows.length === 0 ? (busy ? <p role="status">Loading</p> : !err && <None art="no-results">{changed ? "Nothing matches." : "Nothing recorded yet."}</None>) : (
        <div className="overflow-x-auto">
          <table className="kc-table w-full text-left">
            <thead><tr><th scope="col">When</th>{central && <th scope="col">Campus</th>}<th scope="col">Person</th><th scope="col">Did</th><th scope="col">Record</th><th scope="col">Device</th><th className="kc-go"><span className="sr-only">Details</span></th></tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={`${r.id}-${r.at}`} data-row onClick={(e) => { if (!(e.target as HTMLElement).closest("a, button")) setOpen(r); }}>
                  <th scope="row" className="whitespace-nowrap tabular">{istShort(r.at)}</th>
                  {central && <td>{r.campus}</td>}
                  <td>{whoIs(r)}{r.actor_role && ROLE[r.actor_role] ? `, ${ROLE[r.actor_role].toLowerCase()}` : ""}</td>
                  <td>{kindOf(r)}</td>
                  <td>{[r.entity, r.label].filter(Boolean).join(": ")}{r.detail?.after_publish === true && <span className="kc-warn"><Icon name="warning-circle" size={16} />After results were published</span>}</td>
                  <td>{r.device ?? r.ua}</td>
                  <td className="kc-go"><OpenButton label={`Details, ${whoIs(r)}, ${istShort(r.at)}`} open={open?.id === r.id && open.at === r.at} onClick={() => setOpen(r)} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {more && rows.length > 0 && <div className="more-row"><Btn disabled={busy} onClick={() => void load(true, rows[rows.length - 1])}>Show older</Btn></div>}
    </>
  );
  return (
    <div>
      <SettingsHead title="Access log" actions={<Btn icon="download-simple" disabled={busy} onClick={() => void csv()}>Download</Btn>} />
      <div className="mb-5 flex flex-wrap items-center gap-2">
        {me.central && me.campuses.length > 0 && <Filter label="Campus" value={campus === null ? "" : String(campus)} changed={campus !== null} onChange={(v) => setCampus(v === "" ? null : Number(v))} options={[{ value: "", label: "This campus" }, { value: "-1", label: "All campuses" }, ...me.campuses.map((c) => ({ value: String(c.id), label: c.name }))]} />}
        <Filter label="Figures for" value={String(days)} changed={days !== 7} onChange={(v) => setDays(Number(v))} options={[{ value: "1", label: "Today" }, { value: "7", label: "Last 7 days" }, { value: "30", label: "Last 30 days" }, { value: "90", label: "Last 90 days" }]} />
      </div>
      <Views label="Access log" items={[
        { id: "log", label: "What happened", body: list },
        { id: "people", label: "Who did most", body: insights ? <People s={insights} pick={(id) => { set("actor", id); window.location.hash = "log"; }} /> : <p role="status">Loading</p> },
        ...(me.can_configure ? [{ id: "rules", label: "Who sees this log", body: <Rules me={me} /> }] : []),
      ]} />
      <SidePanel open={!!open} onClose={() => setOpen(null)} title={open ? KIND[open.kind] ?? open.kind : ""}>
        {open && <Entry key={`${open.id}-${open.at}`} row={open} canReveal={me.can_reveal} onPerson={(id) => { setOpen(null); set("actor", id); }} />}
      </SidePanel>
    </div>
  );
}

/** The busiest people over the chosen days, from the lists the database makes; a person missing from a list has an empty cell. */
function People({ s, pick }: { s: Insights; pick: (id: string) => void }) {
  type P = { id: string; name: string; role: string; all?: number; late?: number; files?: number; sensitive?: number };
  const by = new Map<string, P>();
  const add = (list: { actor_id: string; name: string; role?: string; n: number }[], k: "all" | "late" | "files" | "sensitive") => list.forEach((x) => { const p = by.get(x.actor_id) ?? { id: x.actor_id, name: x.name, role: "" }; p[k] = x.n; if (x.role) p.role = x.role; by.set(x.actor_id, p); });
  add(s.most_active, "all"); add(s.odd_people, "late"); add(s.exporters, "files"); add(s.sensitive_people, "sensitive");
  const people = [...by.values()];
  return (
    <>
      <FactBlocks facts={[["Signed in", s.sign_ins], ["Downloads", s.exports], ["Private records opened or changed", s.sensitive]]} />
      {people.length === 0 ? <None>Nothing in these days.</None> : (
        <div className="overflow-x-auto"><table className="kc-table w-full text-left">
          <thead><tr><th scope="col">Person</th><th scope="col">Role</th><th scope="col" className="text-right">Everything</th><th scope="col" className="text-right">Late at night</th><th scope="col" className="text-right">Downloads</th><th scope="col" className="text-right">Private records</th><th className="kc-go"><span className="sr-only">What they did</span></th></tr></thead>
          <tbody>{people.map((p) => <tr key={p.id} data-row onClick={(e) => { if (!(e.target as HTMLElement).closest("button")) pick(p.id); }}><th scope="row">{p.name ?? "Unknown"}</th><td>{ROLE[p.role] ?? p.role}</td><td className="text-right tabular">{p.all}</td><td className="text-right tabular">{p.late}</td><td className="text-right tabular">{p.files}</td><td className="text-right tabular">{p.sensitive}</td><td className="kc-go"><OpenButton label={`What ${p.name ?? "this person"} did`} onClick={() => pick(p.id)} /></td></tr>)}</tbody>
        </table></div>
      )}
      <div className="mt-9 grid items-start gap-9 xl:grid-cols-2">
        <section><h2 className="t-h2 mb-3">Failed 5 times or more in an hour</h2>
          {s.failed_bursts.length === 0 ? <None>Nobody.</None> : <table className="kc-table w-full text-left"><thead><tr><th scope="col">Email</th><th scope="col" className="text-right">Times</th><th scope="col">Last</th></tr></thead><tbody>{s.failed_bursts.map((x, i) => <tr key={i}><th scope="row" className="[overflow-wrap:anywhere]">{x.who}</th><td className="text-right tabular">{x.n}</td><td className="whitespace-nowrap">{istShort(x.last_at)}</td></tr>)}</tbody></table>}</section>
        <section><h2 className="t-h2 mb-3">Use by role</h2>
          {s.by_role.length === 0 ? <None>Nobody.</None> : <table className="kc-table w-full text-left"><thead><tr><th scope="col">Role</th><th scope="col" className="text-right">People</th><th scope="col" className="text-right">Times</th></tr></thead><tbody>{s.by_role.map((r) => <tr key={r.role}><th scope="row">{ROLE[r.role] ?? r.role}</th><td className="text-right tabular">{r.people}</td><td className="text-right tabular">{r.n}</td></tr>)}</tbody></table>}</section>
      </div>
    </>
  );
}

function Entry({ row, canReveal, onPerson }: { row: Row; canReveal: boolean; onPerson: (id: string) => void }) {
  const db = useMemo(() => createClient(), []);
  const [secret, setSecret] = useState<Record<string, [string | null, string | null]> | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  async function reveal() {
    const { data, error } = await db.rpc("access_reveal" as never, { p_id: row.id, p_at: row.at } as never);
    if (error) setMsg(error.message); else setSecret((data as unknown as Record<string, [string | null, string | null]>) ?? {});
  }
  const sample = (row.detail?.sample ?? []) as { student: number; old: string | null; new: string | null }[];
  return (
    <div className="space-y-7">
      <FactsTable className="text-left" facts={[["When", istLong(row.at)], ["Person", whoIs(row)], ["Role", row.actor_role ? ROLE[row.actor_role] ?? row.actor_role : ""], ["Record", [row.entity, row.label].filter(Boolean).join(": ")], ["How", row.kind === "change" && row.action], ["Email tried", row.email], ["Campus", row.campus],
        ["Device", row.device], ["Browser", row.ua ?? "Not known"], ["IP address", `${row.ip ?? "Not known"}${row.country ? ` (${row.country})` : ""}`],
        ["Reason", typeof row.detail?.reason === "string" && String(row.detail.reason).replace(/_/g, " ")], ["Rows", typeof row.detail?.rows === "number" && String(row.detail.rows)],
        ["Timing", row.detail?.after_publish === true && <State kind="act" word="After results were published" />]]} />
      {row.actor_id && <Btn size={28} onClick={() => onPerson(row.actor_id!)}>Everything this person did</Btn>}
      {row.diff && (
        <section>
          <h3 className="t-h2 mb-3">What changed</h3>
          <table className="kc-table w-full text-left"><thead><tr><th scope="col">Field</th><th scope="col">Before</th><th scope="col">After</th></tr></thead>
            <tbody>{Object.entries(row.diff).map(([k, [a, b]]) => { const real = secret?.[k]; return <tr key={k}><th scope="row">{k.replace(/_/g, " ")}</th><td className="break-all">{(real ? real[0] : a) ?? ""}</td><td className="break-all">{(real ? real[1] : b) ?? ""}</td></tr>; })}</tbody></table>
          {row.masked && !secret && (canReveal ? <Btn size={28} icon="eye" className="mt-3" onClick={() => void reveal()}>Show hidden values. This is recorded</Btn> : <p className="mt-3">Phone, ID, bank and money values are hidden.</p>)}
          {msg && <p role="alert" className="kc-warn mt-3"><Icon name="warning-circle" size={18} />{msg}</p>}
        </section>
      )}
      {sample.length > 0 && (
        <section>
          <h3 className="t-h2 mb-3">{typeof row.detail?.rows === "number" && Number(row.detail.rows) > sample.length ? `The first ${sample.length} changes` : "Changes made together"}</h3>
          <table className="kc-table w-full text-left"><thead><tr><th scope="col">Student</th><th scope="col">Before</th><th scope="col">After</th></tr></thead>
            <tbody>{sample.map((x, i) => <tr key={i}><th scope="row" className="tabular">{x.student}</th><td>{x.old ?? ""}</td><td>{x.new ?? ""}</td></tr>)}</tbody></table>
        </section>
      )}
    </div>
  );
}

/** Who may see the log and hidden values: switches, saved at once. How long it is kept: Save. */
function Rules({ me }: { me: AccessMe }) {
  const db = useMemo(() => createClient(), []);
  const act = useAct();
  const [who, setWho] = useState({ office_can_view: me.settings.office_can_view, reveal_allowed: me.settings.reveal_allowed });
  const keep = useDraft({ changes: me.settings.keep_changes_months, views: me.settings.keep_views_months });
  const save = async (w: typeof who, k: { changes: number; views: number }) => {
    const { error } = await db.rpc("access_log_settings_save" as never, { p_office_can_view: w.office_can_view, p_reveal_allowed: w.reveal_allowed, p_keep_changes: k.changes, p_keep_views: k.views } as never);
    return error ? { ok: false, error: error.message } : { ok: true };
  };
  const flip = (k: keyof typeof who) => async (on: boolean) => { const next = { ...who, [k]: on }; const r = await save(next, keep.base); if (r.ok) setWho(next); return r; };
  return (
    <>
      <SettingRows title="Who sees it">
        <SettingRow label="The office can see the access log"><LiveSwitch checked={who.office_can_view} label="The office can see the access log" save={flip("office_can_view")} askOff={{ title: "Hide the access log from the office?", text: "Office staff will no longer open it.", confirm: "Turn off" }} /></SettingRow>
        <SettingRow label="Management can see hidden values" help="Phone, ID, bank and money. Only management can turn this on, and each look is recorded."><LiveSwitch checked={who.reveal_allowed} label="Management can see hidden values" save={flip("reveal_allowed")} /></SettingRow>
      </SettingRows>
      <section>
        <h2 className="t-h2 mb-4">How long it is kept</h2>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Changes and downloads" htmlFor="al-keep-c" hint="At least this long, and always while the person is here and for a year after they leave"><Select id="al-keep-c" value={keep.value.changes} onChange={(e) => keep.set({ ...keep.value, changes: Number(e.target.value) })}>{[12, 24, 36, 60, 84].map((m) => <option key={m} value={m}>{m / 12} year{m > 12 ? "s" : ""}</option>)}</Select></Field>
          <Field label="Sign-ins and pages opened" htmlFor="al-keep-v" hint="Pages opened go after this; sign-ins stay while the person is here and for a year after they leave"><Select id="al-keep-v" value={keep.value.views} onChange={(e) => keep.set({ ...keep.value, views: Number(e.target.value) })}>{[6, 12, 24, 36].map((m) => <option key={m} value={m}>{m < 12 ? `${m} months` : `${m / 12} year${m > 12 ? "s" : ""}`}</option>)}</Select></Field>
        </div>
        <SaveBar changed={keep.changed} act={act} onUndo={keep.undo} onSave={() => act.run(() => save(who, keep.value), keep.keep, "Saved")} />
      </section>
      <Notice said={act.said} onClose={act.hush} />
    </>
  );
}
