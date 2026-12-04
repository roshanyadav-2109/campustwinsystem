"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/field";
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

const KIND: Record<string, { label: string; tone: string }> = {
  sign_in: { label: "Signed in", tone: "text-[#107C10] border-[#107C10]/40" },
  sign_in_failed: { label: "Sign-in failed", tone: "text-down border-down/40" },
  sign_out: { label: "Signed out", tone: "text-ink-500 border-hair" },
  change: { label: "Changed", tone: "text-[#2a5ee0] border-[#2a5ee0]/40" },
  export: { label: "Downloaded", tone: "text-[#8A5A00] border-[#8A5A00]/40" },
  download: { label: "Downloaded file", tone: "text-[#8A5A00] border-[#8A5A00]/40" },
  view: { label: "Viewed", tone: "text-ink-700 border-hair" },
  refused: { label: "Refused", tone: "text-down border-down/40" },
  reveal: { label: "Saw hidden values", tone: "text-down border-down/40" },
};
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
  const [open, setOpen] = useState<Row | null>(null);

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
    const lines = all.map((r) => [istLong(r.at), r.campus, r.actor_name, ROLE[r.actor_role ?? ""] ?? r.actor_role, KIND[r.kind]?.label ?? r.kind, r.entity, r.label,
      r.diff ? Object.entries(r.diff).map(([k, [a, b]]) => `${k}: ${a ?? "—"} → ${b ?? "—"}`).join("; ") : "", r.email, r.ip, r.ua, r.country, r.device].map(esc).join(","));
    const name = `access-log-${new Date().toISOString().slice(0, 10)}.csv`;
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob(["﻿" + [head.join(","), ...lines].join("\r\n")], { type: "text/csv;charset=utf-8" }));
    a.download = name; a.click(); URL.revokeObjectURL(a.href);
    logDownload("Access log", name, { rows: all.length });
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end gap-3">
        {me.central && me.campuses.length > 0 && (
          <label className="text-[13px] text-ink-700">Campus
            <Select id="al-campus" className="mt-1" value={campus ?? ""} onChange={(e) => setCampus(e.target.value === "" ? null : Number(e.target.value))}>
              <option value="">This campus</option>
              <option value="-1">All campuses</option>
              {me.campuses.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </Select>
          </label>
        )}
        <label className="text-[13px] text-ink-700">Insights for
          <Select id="al-days" className="mt-1" value={days} onChange={(e) => setDays(Number(e.target.value))}>
            <option value={1}>Today</option><option value={7}>Last 7 days</option><option value={30}>Last 30 days</option><option value={90}>Last 90 days</option>
          </Select>
        </label>
      </div>

      {insights && <InsightCards s={insights} pick={(id) => set("actor", id)} />}

      <Card>
        <CardHeader title={person ? `Timeline: ${person.name ?? "Unknown"}` : "Entries"} action={
          <div className="flex gap-2">
            {person && <Button size="sm" variant="ghost" onClick={() => set("actor", "")}>Everyone</Button>}
            <Button size="sm" variant="subtle" disabled={busy} onClick={() => void csv()}>Download CSV</Button>
          </div>} />
        <CardBody className="space-y-3">
          <div className="grid gap-2 sm:grid-cols-3 lg:grid-cols-7">
            <Select id="al-person" aria-label="Person" value={f.actor} onChange={(e) => set("actor", e.target.value)}>
              <option value="">Everyone</option>
              {person && !people.some((p) => p.id === person.id) && <option value={person.id}>{person.name ?? "Unknown"}</option>}
              {people.map((p) => <option key={p.id} value={p.id}>{p.name ?? "Unknown"}</option>)}
            </Select>
            <Select id="al-role" aria-label="Role" value={f.role} onChange={(e) => set("role", e.target.value)}>
              <option value="">Every role</option><option value="staff">Staff</option><option value="guardian">Parents</option><option value="student">Students</option>
            </Select>
            <Select id="al-kind" aria-label="Action" value={f.kind} onChange={(e) => set("kind", e.target.value)}>
              <option value="">Every action</option><option value="sign_ins">Sign-ins and sign-outs</option>
              {Object.entries(KIND).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
            </Select>
            <Select id="al-entity" aria-label="Record" value={f.entity} onChange={(e) => set("entity", e.target.value)}>
              <option value="">Every record</option>{entities.map((x) => <option key={x} value={x}>{x}</option>)}
            </Select>
            <Input id="al-q" aria-label="Search" placeholder="Search name, record, email" value={f.q} onChange={(e) => set("q", e.target.value)} />
            <Input id="al-from" aria-label="From" type="date" value={f.from} onChange={(e) => set("from", e.target.value)} />
            <Input id="al-to" aria-label="To" type="date" value={f.to} onChange={(e) => set("to", e.target.value)} />
          </div>
          {err && <p className="text-[13px] font-medium text-down" role="alert">{err}</p>}
          {person ? <Timeline rows={rows} onOpen={setOpen} /> : <Table rows={rows} central={me.central && campus === -1} onOpen={setOpen} onPerson={(id) => set("actor", id)} />}
          {!rows.length && !busy && <p className="py-6 text-center text-[13px] text-ink-500">Nothing matches these filters.</p>}
          {more && <div className="text-center"><Button size="sm" variant="subtle" disabled={busy} onClick={() => void load(true, rows[rows.length - 1])}>Show older entries</Button></div>}
        </CardBody>
      </Card>

      {me.can_configure && <SettingsCard me={me} />}
      {open && <Drawer row={open} canReveal={me.can_reveal} onClose={() => setOpen(null)} />}
    </div>
  );
}

function Pill({ kind }: { kind: string }) {
  const k = KIND[kind] ?? { label: kind, tone: "text-ink-700 border-hair" };
  return <span className={`inline-block whitespace-nowrap rounded-sm border px-1.5 py-0.5 text-[12px] font-medium ${k.tone}`}>{k.label}</span>;
}

function InsightCards({ s, pick }: { s: Insights; pick: (id: string) => void }) {
  const tiles: [string, number, boolean][] = [
    ["Sign-ins", s.sign_ins, false], ["Failed sign-ins", s.failed, s.failed > 0], ["Downloads", s.exports, false],
    ["Late-night activity (10 pm–6 am)", s.odd_hours, s.odd_hours > 0], ["Sensitive records opened or changed", s.sensitive, false],
    ["Marks changed after publishing", s.after_publish, s.after_publish > 0], ["Refused pages", s.refused, s.refused > 5],
  ];
  const list = (title: string, items: { actor_id?: string; name?: string; who?: string; role?: string; n: number; last_at?: string }[], unit: string) => (
    <Card>
      <CardHeader title={title} />
      <CardBody className="space-y-1 text-[13px]">
        {items.length ? items.map((x, i) => (
          <div key={i} className="flex items-center justify-between gap-2">
            {x.actor_id ? <button type="button" className="truncate text-left font-medium text-[#2a5ee0] hover:underline" onClick={() => pick(x.actor_id!)}>{x.name ?? "Unknown"}</button>
              : <span className="truncate">{x.who ?? x.name}</span>}
            <span className="shrink-0 tabular text-ink-500">{x.n} {unit}{x.last_at ? ` · ${istShort(x.last_at)}` : ""}</span>
          </div>)) : <p className="text-ink-500">None.</p>}
      </CardBody>
    </Card>
  );
  return (
    <div className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-7">
        {tiles.map(([label, n, warn]) => (
          <Card key={label}><CardBody>
            <div className="text-[12px] text-ink-500">{label}</div>
            <div className={`mt-1 tabular text-[24px] font-semibold leading-none ${warn ? "text-down" : "text-ink-900"}`}>{n}</div>
          </CardBody></Card>
        ))}
      </div>
      <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
        {list("Most active", s.most_active, "actions")}
        {list("Late-night activity", s.odd_people, "actions")}
        {list("Most downloads", s.exporters, "downloads")}
        {list("Sensitive records", s.sensitive_people, "times")}
        {list("Repeated failed sign-ins (5+ in an hour)", s.failed_bursts, "failures")}
        <Card><CardHeader title="Use by role" /><CardBody className="space-y-1 text-[13px]">
          {s.by_role.length ? s.by_role.map((r) => (
            <div key={r.role} className="flex justify-between"><span>{ROLE[r.role] ?? r.role}</span><span className="tabular text-ink-500">{r.n} actions · {r.people} people</span></div>
          )) : <p className="text-ink-500">None.</p>}
        </CardBody></Card>
      </div>
    </div>
  );
}

function Table({ rows, central, onOpen, onPerson }: { rows: Row[]; central: boolean; onOpen: (r: Row) => void; onPerson: (id: string) => void }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[760px] text-[13px]">
        <thead><tr className="border-b border-hair text-left text-ink-500">
          <th className="py-2 pr-3 font-semibold">When</th>{central && <th className="py-2 pr-3 font-semibold">Campus</th>}
          <th className="py-2 pr-3 font-semibold">Person</th><th className="py-2 pr-3 font-semibold">Action</th>
          <th className="py-2 pr-3 font-semibold">Record</th><th className="py-2 pr-3 font-semibold">Device</th><th />
        </tr></thead>
        <tbody>
          {rows.map((r) => (
            <tr key={`${r.id}-${r.at}`} className="border-b border-hair align-top last:border-0">
              <td className="whitespace-nowrap py-2 pr-3 tabular text-ink-700">{istShort(r.at)}</td>
              {central && <td className="py-2 pr-3">{r.campus}</td>}
              <td className="py-2 pr-3">
                {r.actor_id ? <button type="button" className="text-left font-medium text-[#2a5ee0] hover:underline" onClick={() => onPerson(r.actor_id!)}>{r.actor_name ?? "Unknown"}</button>
                  : <span className="text-ink-700">{r.actor_name === "Eternity or system" ? "System" : r.actor_name ?? r.email ?? "Unknown"}</span>}
                <div className="text-[12px] text-ink-500">{ROLE[r.actor_role ?? ""] ?? ""}</div>
              </td>
              <td className="py-2 pr-3"><Pill kind={r.kind} />{r.action && r.kind === "change" && <span className="ml-1 text-[12px] text-ink-500">{r.action}</span>}</td>
              <td className="py-2 pr-3"><div className="font-medium text-ink-900">{r.entity}</div><div className="text-ink-700">{r.label}</div>
                {r.diff && <div className="text-[12px] text-ink-500">{Object.keys(r.diff).slice(0, 4).join(", ")}{Object.keys(r.diff).length > 4 ? "…" : ""}</div>}
                {r.detail?.after_publish === true && <div className="text-[12px] font-medium text-down">After results were published</div>}
              </td>
              <td className="py-2 pr-3 text-[12px] text-ink-500">{[r.device, r.ua, r.ip, r.country].filter(Boolean).join(" · ")}</td>
              <td className="py-2"><Button size="sm" variant="ghost" onClick={() => onOpen(r)}>Details</Button></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Timeline({ rows, onOpen }: { rows: Row[]; onOpen: (r: Row) => void }) {
  const days = new Map<string, Row[]>();
  for (const r of rows) { const d = istLong(r.at).split(",").slice(0, 1).join(""); days.set(d, [...(days.get(d) ?? []), r]); }
  return (
    <ol className="space-y-4">
      {[...days.entries()].map(([d, list]) => (
        <li key={d}>
          <div className="mb-1 text-[13px] font-semibold text-ink-900">{d}</div>
          <ul className="space-y-1 border-l border-hair pl-3">
            {list.map((r) => (
              <li key={`${r.id}-${r.at}`} className="flex flex-wrap items-center gap-2 text-[13px]">
                <span className="tabular text-ink-500">{istShort(r.at).split(", ")[1]}</span><Pill kind={r.kind} />
                <span className="text-ink-900">{[r.entity, r.label].filter(Boolean).join(": ")}</span>
                <span className="text-[12px] text-ink-500">{[r.device, r.ua, r.ip].filter(Boolean).join(" · ")}</span>
                <button type="button" className="text-[12px] text-[#2a5ee0] hover:underline" onClick={() => onOpen(r)}>Details</button>
              </li>
            ))}
          </ul>
        </li>
      ))}
    </ol>
  );
}

function Drawer({ row, canReveal, onClose }: { row: Row; canReveal: boolean; onClose: () => void }) {
  const db = useMemo(() => createClient(), []);
  const [secret, setSecret] = useState<Record<string, [string | null, string | null]> | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  useEffect(() => { const k = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); }; window.addEventListener("keydown", k); return () => window.removeEventListener("keydown", k); }, [onClose]);
  async function reveal() {
    const { data, error } = await db.rpc("access_reveal" as never, { p_id: row.id, p_at: row.at } as never);
    if (error) setMsg(error.message); else setSecret((data as unknown as Record<string, [string | null, string | null]>) ?? {});
  }
  const sample = (row.detail?.sample ?? []) as { student: number; old: string | null; new: string | null }[];
  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/40" role="dialog" aria-modal="true" aria-label="Entry details" onClick={onClose}>
      <div className="h-full w-full max-w-md overflow-y-auto bg-white p-5 text-[13px]" onClick={(e) => e.stopPropagation()}>
        <div className="mb-3 flex items-start justify-between gap-3">
          <div><Pill kind={row.kind} /><div className="mt-1 text-[15px] font-semibold text-ink-900">{[row.entity, row.label].filter(Boolean).join(": ")}</div></div>
          <Button size="sm" variant="ghost" onClick={onClose}>Close</Button>
        </div>
        <dl className="grid grid-cols-[110px_1fr] gap-x-3 gap-y-1">
          <dt className="text-ink-500">When</dt><dd className="tabular">{istLong(row.at)}</dd>
          <dt className="text-ink-500">Who</dt><dd>{row.actor_name ?? "Unknown"} {row.actor_role ? `(${ROLE[row.actor_role] ?? row.actor_role})` : ""}</dd>
          {row.email && (<><dt className="text-ink-500">Email tried</dt><dd>{row.email}</dd></>)}
          <dt className="text-ink-500">Campus</dt><dd>{row.campus}</dd>
          {row.device && (<><dt className="text-ink-500">Device name</dt><dd>{row.device}</dd></>)}
          <dt className="text-ink-500">Browser</dt><dd>{row.ua ?? "Not known"}</dd>
          <dt className="text-ink-500">IP address</dt><dd className="tabular">{row.ip ?? "Not known"}{row.country ? ` (${row.country})` : ""}</dd>
          {typeof row.detail?.reason === "string" && (<><dt className="text-ink-500">Reason</dt><dd>{String(row.detail.reason).replace(/_/g, " ")}</dd></>)}
          {typeof row.detail?.rows === "number" && (<><dt className="text-ink-500">Rows</dt><dd className="tabular">{String(row.detail.rows)}</dd></>)}
        </dl>
        {row.diff && (
          <div className="mt-4">
            <div className="mb-1 font-semibold text-ink-900">What changed</div>
            <table className="w-full"><thead><tr className="text-left text-ink-500"><th className="py-1 pr-2 font-medium">Field</th><th className="py-1 pr-2 font-medium">Before</th><th className="py-1 font-medium">After</th></tr></thead>
              <tbody>{Object.entries(row.diff).map(([k, [a, b]]) => {
                const real = secret?.[k];
                return <tr key={k} className="border-t border-hair align-top"><td className="py-1 pr-2 text-ink-700">{k.replace(/_/g, " ")}</td>
                  <td className="break-all py-1 pr-2">{(real ? real[0] : a) ?? "—"}</td><td className="break-all py-1">{(real ? real[1] : b) ?? "—"}</td></tr>;
              })}</tbody></table>
            {row.masked && !secret && (canReveal
              ? <Button size="sm" variant="subtle" className="mt-2" onClick={() => void reveal()}>Show hidden values (this is recorded)</Button>
              : <p className="mt-2 text-[12px] text-ink-500">Phone, ID, bank and money values are hidden.</p>)}
            {msg && <p className="mt-1 text-[12px] text-down">{msg}</p>}
          </div>
        )}
        {sample.length > 0 && (
          <div className="mt-4">
            <div className="mb-1 font-semibold text-ink-900">Changes in this batch{typeof row.detail?.rows === "number" && Number(row.detail.rows) > sample.length ? ` (first ${sample.length})` : ""}</div>
            <table className="w-full"><thead><tr className="text-left text-ink-500"><th className="py-1 pr-2 font-medium">Student</th><th className="py-1 pr-2 font-medium">Before</th><th className="py-1 font-medium">After</th></tr></thead>
              <tbody>{sample.map((x, i) => <tr key={i} className="border-t border-hair"><td className="py-1 pr-2 tabular">#{x.student}</td><td className="py-1 pr-2">{x.old ?? "—"}</td><td className="py-1">{x.new ?? "—"}</td></tr>)}</tbody></table>
          </div>
        )}
      </div>
    </div>
  );
}

function SettingsCard({ me }: { me: AccessMe }) {
  const db = useMemo(() => createClient(), []);
  const [s, setS] = useState(me.settings);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  async function save() {
    const { error } = await db.rpc("access_log_settings_save" as never, { p_office_can_view: s.office_can_view, p_reveal_allowed: s.reveal_allowed, p_keep_changes: s.keep_changes_months, p_keep_views: s.keep_views_months } as never);
    setMsg(error ? { ok: false, text: error.message } : { ok: true, text: "Saved." });
  }
  return (
    <Card>
      <CardHeader title="Who sees the access log, and for how long it is kept" />
      <CardBody className="space-y-3 text-[13px]">
        <label className="flex items-center gap-2"><input id="al-office" type="checkbox" checked={s.office_can_view} onChange={(e) => setS({ ...s, office_can_view: e.target.checked })} /> The office can see the access log</label>
        <label className="flex items-center gap-2"><input id="al-reveal" type="checkbox" checked={s.reveal_allowed} onChange={(e) => setS({ ...s, reveal_allowed: e.target.checked })} /> Management can see hidden phone, ID, bank and money values (only management can switch this on; each look is recorded)</label>
        <div className="flex flex-wrap gap-4">
          <label>Keep changes and downloads for
            <Select id="al-keep-c" className="mt-1" value={s.keep_changes_months} onChange={(e) => setS({ ...s, keep_changes_months: Number(e.target.value) })}>
              {[12, 24, 36, 60, 84].map((m) => <option key={m} value={m}>{m / 12} year{m > 12 ? "s" : ""}</option>)}
            </Select>
          </label>
          <label>Keep sign-ins and views for
            <Select id="al-keep-v" className="mt-1" value={s.keep_views_months} onChange={(e) => setS({ ...s, keep_views_months: Number(e.target.value) })}>
              {[6, 12, 24, 36].map((m) => <option key={m} value={m}>{m < 12 ? `${m} months` : `${m / 12} year${m > 12 ? "s" : ""}`}</option>)}
            </Select>
          </label>
        </div>
        <div className="flex items-center gap-3"><Button size="sm" onClick={() => void save()}>Save</Button>
          {msg && <span className={msg.ok ? "text-[#107C10]" : "text-down"} role="status">{msg.text}</span>}</div>
      </CardBody>
    </Card>
  );
}
