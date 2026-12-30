import { Who } from "@/components/who";
import { requireOwnerOrHead } from "@/lib/context";
import { loose } from "@/lib/loose";
import { directoryOn, providerConfig } from "@/lib/directory-config";
import { Section, Table, td, tdHide, Empty, btnGhost, btnPrimary, btnQuiet, linkCls } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { previewSync, applySync, disconnectDirectory, clearCheck } from "./actions";

export const metadata = { title: "Staff from Google or Microsoft" };

type Row = { ext_id: string; email: string; name: string | null; action: string; code: string | null; reason: string | null; changes: Record<string, { from: unknown; to: unknown }> };
const MSG: Record<string, string> = {
  connected: "Connected. Make a preview to see what would change.", failed: "Could not connect. Try again.", norefresh: "Access was not given. Try again and accept every question.",
  denied: "Only the owner or an HR Head can do this.", off: "This is not switched on yet. Ask Eternity.", bad: "Unknown provider.",
};
const when = (ts: string | null) => (ts ? new Date(ts).toLocaleString("en-IN", { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit", hour12: true, timeZone: "Asia/Kolkata" }) : "Never");
const show = (v: unknown) => (v === null || v === undefined || v === "" ? "none" : String(v));

// Optional, read-only import from Google Workspace or Microsoft 365: name, work email, department, job title, manager.
// Preview first, apply by choice, never deletes anyone; people who left the directory are only marked "check".
export default async function DirectorySync({ searchParams }: { searchParams: Promise<{ msg?: string }> }) {
  const ctx = await requireOwnerOrHead();
  const msg = MSG[(await searchParams).msg ?? ""];
  const on = directoryOn();
  const db = loose(ctx.db);
  const [{ data: conn }, { data: run }, { data: links }] = await Promise.all([
    db.from("directory_conn").select("provider, account, connected_at, last_run_at").eq("org_id", ctx.org.id).maybeSingle(),
    db.from("directory_run").select("id, provider, summary, rows, created_at").eq("org_id", ctx.org.id).eq("status", "preview").order("id", { ascending: false }).limit(1).maybeSingle(),
    db.from("directory_link").select("employee_id, check_reason").eq("org_id", ctx.org.id).eq("needs_check", true).limit(200),
  ]);
  const checkIds = ((links ?? []) as { employee_id: number; check_reason: string | null }[]);
  const { data: emps } = checkIds.length ? await db.from("employee").select("id, code, full_name").eq("org_id", ctx.org.id).in("id", checkIds.map((l) => l.employee_id)) : { data: [] };
  const emp = new Map(((emps ?? []) as { id: number; code: string; full_name: string }[]).map((e) => [e.id, e]));
  const rows = ((run?.rows ?? []) as Row[]).filter((r) => r.action !== "same").slice(0, 300);
  const sum = (run?.summary ?? {}) as Record<string, number>;
  const g = providerConfig("google") !== null;
  const m = providerConfig("microsoft") !== null;

  return (
    <div>
      {msg && <p role="status" className="mb-4 rounded-md border border-cx-border px-3 py-2 text-[13px] text-cx-text-2">{msg}</p>}
      <Section title="Connect Google or Microsoft" desc="HR only reads name, work email, department, job title and manager. It changes nothing in Google or Microsoft and removes nobody here.">
        {!on ? (
          <Empty>This is not switched on yet. Ask Eternity.</Empty>
        ) : conn ? (
          <div className="flex flex-wrap items-center gap-3 text-[13px] text-cx-text-2">
            <span>Connected to {conn.provider === "google" ? "Google Workspace" : "Microsoft 365"} by {conn.account ?? "an administrator"} on {when(conn.connected_at)}. Last preview: {when(conn.last_run_at)}.</span>
            <ActionForm action={previewSync}><Submit className={btnPrimary} pending="Reading the list">Make a preview</Submit></ActionForm>
            <ActionForm action={disconnectDirectory}><Submit className={btnQuiet} pending="Disconnecting">Disconnect</Submit></ActionForm>
          </div>
        ) : (
          <div className="flex flex-wrap gap-3">
            {g && <a className={btnGhost} href="/api/directory/start?provider=google">Connect Google Workspace</a>}
            {m && <a className={btnGhost} href="/api/directory/start?provider=microsoft">Connect Microsoft 365</a>}
            {!g && !m && <Empty>This is not switched on yet. Ask Eternity.</Empty>}
            <p className="w-full text-[12.5px] text-cx-muted">A Google Workspace administrator (or a Microsoft 365 administrator, who must allow read access to users for the organisation) has to sign in once.</p>
          </div>
        )}
      </Section>

      {run && (
        <Section title="Preview" desc={`Made ${when(run.created_at)}. Nothing has changed yet. ${sum.update ?? 0} to update, ${sum.new ?? 0} new, ${sum.check ?? 0} to check, ${sum.same ?? 0} already the same.`}>
          {rows.length === 0 ? <Empty>Everything already matches.</Empty> : (
            <Table head={[{ label: "Person" }, { label: "ID no.", hide: true }, { label: "What would happen" }, { label: "Details" }]}>
              {rows.map((r) => (
                <tr key={r.ext_id + r.action}>
                  <td className={td}><Who id={r.code} name={r.name ?? r.email} small={r.email} /></td><td className={tdHide}>{r.code}</td>
                  <td className={td}>{r.action === "new" ? "New person" : r.action === "update" ? "Update" : r.action === "check" ? "Check" : "Skip (not in the list)"}</td>
                  <td className={td}>
                    {r.action === "check" ? r.reason : Object.entries(r.changes ?? {}).map(([k, v]) => <div key={k}>{k === "manager" ? "manager" : k}: {k === "manager" ? String((v as { email?: string }).email ?? "") : `${show(v.from)} to ${show(v.to)}`}</div>)}
                  </td>
                </tr>
              ))}
            </Table>
          )}
          <ActionForm action={applySync} className="mt-4 space-y-2">
            <input type="hidden" name="run" value={run.id} />
            <p className="text-[13px] font-medium text-cx-text">Apply these changes</p>
            <div className="flex flex-wrap gap-4 text-[13px] text-cx-text-2">
              {["name", "email", "department", "title", "manager"].map((f) => <label key={f} className="flex items-center gap-1.5"><input type="checkbox" name="field" value={f} defaultChecked={f !== "email"} /> {f}</label>)}
              <label className="flex items-center gap-1.5"><input type="checkbox" name="add_new" /> Also add the new people</label>
            </div>
            <p className="text-[12.5px] text-cx-muted">People to check are only listed below.</p>
            <Submit className={btnPrimary} pending="Applying">Apply</Submit>
          </ActionForm>
        </Section>
      )}

      <Section title="People to check" desc="They are suspended or missing there. Nothing was changed here. If they have left, record it in Leaving.">
        {checkIds.length === 0 ? <Empty>No one is marked.</Empty> : (
          <Table head={[{ label: "Person" }, { label: "ID no.", hide: true }, { label: "Why" }, { label: "" }]}>
            {checkIds.map((l) => (
              <tr key={l.employee_id}>
                <td className={td}><Who id={l.employee_id} name={emp.get(l.employee_id)?.full_name ?? "Staff member"} href={`/employees/${l.employee_id}`} /></td><td className={tdHide}>{emp.get(l.employee_id)?.code}</td>
                <td className={td}>{l.check_reason}</td>
                <td className={td + " text-right"}><ActionForm action={clearCheck}><input type="hidden" name="employee" value={l.employee_id} /><Submit className={btnQuiet}>Mark as checked</Submit></ActionForm></td>
              </tr>
            ))}
          </Table>
        )}
      </Section>
    </div>
  );
}
