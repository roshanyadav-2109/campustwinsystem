"use client";
import { useState } from "react";
import { btnGhost, btnPrimary, inputCls, labelCls } from "@/components/ui";
import { purgeOld, reportSeen, saveChatSettings, syncTeams } from "../actions";

type Cfg = { dm_scope: string; team_groups: boolean; allow_files: boolean; retention_months: number | null };

export function SettingsForm({ cfg }: { cfg: Cfg }) {
  const [scope, setScope] = useState(cfg.dm_scope);
  const [team, setTeam] = useState(cfg.team_groups);
  const [files, setFiles] = useState(cfg.allow_files);
  const [months, setMonths] = useState(cfg.retention_months ? String(cfg.retention_months) : "");
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const run = async (f: () => Promise<{ error?: string; n?: number }>, ok: (n?: number) => string) => {
    setErr(null); setMsg(null);
    const r = await f();
    if (r.error) setErr(r.error); else setMsg(ok(r.n));
  };
  return (
    <div className="space-y-3">
      <div>
        <label htmlFor="scope" className={labelCls}>Who can start a one-to-one chat</label>
        <select id="scope" className={inputCls} value={scope} onChange={(e) => setScope(e.target.value)}>
          <option value="anyone">Anyone in the organisation</option>
          <option value="limited">Only HR, and a person&apos;s manager or team members</option>
        </select>
      </div>
      <label className="flex items-center gap-2 text-[13.5px] text-cx-text"><input type="checkbox" checked={team} onChange={(e) => setTeam(e.target.checked)} /> Make team groups from departments and managers</label>
      <label className="flex items-center gap-2 text-[13.5px] text-cx-text"><input type="checkbox" checked={files} onChange={(e) => setFiles(e.target.checked)} /> Allow files in chat (PDF, Word, images up to 10 MB)</label>
      <div>
        <label htmlFor="months" className={labelCls}>Keep messages for (months, empty = for ever)</label>
        <input id="months" className={inputCls} inputMode="numeric" value={months} onChange={(e) => setMonths(e.target.value.replace(/\D/g, "").slice(0, 3))} />
      </div>
      <div className="flex flex-wrap gap-2">
        <button className={btnPrimary} onClick={() => run(() => saveChatSettings(scope, team, files, months ? Number(months) : null), () => "Saved.")}>Save</button>
        <button className={btnGhost} onClick={() => run(syncTeams, (n) => `Team groups updated (${n} groups).`)}>Update team groups now</button>
        <button className={btnGhost} onClick={() => { if (window.confirm("Delete all messages older than the keep period? This cannot be undone.")) run(purgeOld, (n) => `${n ?? 0} old messages cleared.`); }}>Clear old messages now</button>
      </div>
      <p className="text-[12.5px] text-cx-muted">Old messages are also cleared every night. Save the settings before updating team groups.</p>
      {msg && <p role="status" className="text-[13px] text-cx-text-2">{msg}</p>}
      {err && <p role="alert" className="text-[13px] text-cx-bad">{err}</p>}
    </div>
  );
}

export function ReportRow({ r }: { r: { id: number; at: string; status: string; reason: string; text: string | null; reporter: string; reported: string | null } }) {
  const [seen, setSeen] = useState(r.status === "seen");
  return (
    <li className="px-5 py-3 text-[13.5px]">
      <p className="text-cx-text">{r.reporter} reported {r.reported ?? "a message"}: {r.reason}</p>
      {r.text && <p className="mt-1 rounded bg-cx-raised px-2 py-1 text-[13px] text-cx-text-2">{r.text}</p>}
      <p className="mt-1 text-[12px] text-cx-muted">{new Date(r.at).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })}
        {seen ? " - seen" : <> - <button className="text-cx-link hover:underline" onClick={async () => { const x = await reportSeen(r.id); if (!x.error) setSeen(true); }}>Mark as seen</button></>}</p>
    </li>
  );
}
