import { redirect, notFound } from "next/navigation";
import { createAdminClient } from "@/lib/supabase/admin";
import { getOwnerEmail } from "@/lib/owner";
import { ZoneHeader } from "@/components/console/table";
import { Section, inputCls, labelCls, btnPrimary, btnGhost } from "@/components/console/ui";
import { ActForm } from "@/components/console/link-forms";
import { restoreClosure, setLegalHold } from "@/app/console/closure-actions";
import { AREA_LABEL, AREA_ORDER } from "@/lib/closure-export";
import type { ClosureRow } from "../page";

export const metadata = { title: "Closure" };
type Ev = { id: number; at: string; step: string; by_label: string | null; detail: Record<string, unknown> };
type Tbl = { area: string; tbl: string; rows: number };
const when = (d: string | null) => (d ? new Date(d).toLocaleString("en-IN", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Kolkata" }) : "");
const STEP: Record<string, string> = {
  closed: "Closed", restored: "Restored", legal_hold_on: "Legal hold on", legal_hold_off: "Legal hold lifted",
  archive_started: "Archive started", archive_copied: "Copied to the archive and checked", archived: "Archived (rows left live)",
  archive_blocked: "Archive blocked", archive_step_failed: "Archive step failed", restored_from_archive: "Restored from the archive",
};

export default async function ClosurePage({ params }: { params: Promise<{ id: string }> }) {
  if (!(await getOwnerEmail())) redirect("/console");
  const id = Number((await params).id);
  if (!id) notFound();
  const core = createAdminClient().schema("core" as never);
  const [{ data: list }, { data: evs }] = await Promise.all([
    core.rpc("closure_list" as never),
    core.from("closure_event" as never).select("id, at, step, by_label, detail").eq("closure_id" as never, id as never).order("at" as never),
  ]);
  const c = ((list ?? []) as ClosureRow[]).find((x) => x.id === id);
  if (!c) notFound();
  const open = c.status === "closed" || c.status === "archiving";
  const tables = open ? (((await core.rpc("closure_export_tables" as never, { p_closure: id } as never)).data ?? []) as Tbl[]) : [];
  const areas = AREA_ORDER.filter((a) => tables.some((t) => t.area === a));

  return (
    <div>
      <ZoneHeader title={c.label} sub={`${c.kind === "account" ? "Whole account" : "One campus"} · ${c.status_text}`} />
      <div className="grid items-start gap-4 xl:grid-cols-3">
        <div className="space-y-4 xl:col-span-2">
          <Section title="Export" desc={open ? "Everything it holds, table by table, made when you click. CSV opens in a spreadsheet; JSON lines keep every detail." : "Available while the institution is closed and not yet archived."} flush>
            {open && (
              <ul className="divide-y divide-cx-line">
                {areas.map((a) => (
                  <li key={a} className="px-5 py-3">
                    <p className="text-[13.5px] font-medium text-cx-text">{AREA_LABEL[a]}</p>
                    <ul className="mt-1 space-y-0.5">
                      {tables.filter((t) => t.area === a).map((t) => (
                        <li key={t.tbl} className="flex flex-wrap items-center gap-x-3 text-[12.5px] text-cx-text-2">
                          <span className="min-w-[220px] font-mono">{t.tbl}</span>
                          <span className="tabular-nums text-cx-muted">{Number(t.rows).toLocaleString("en-IN")} rows</span>
                          <a className="text-[#0b57d0] hover:underline" href={`/console/closures/${id}/export?tbl=${encodeURIComponent(t.tbl)}&format=csv`}>CSV</a>
                          <a className="text-[#0b57d0] hover:underline" href={`/console/closures/${id}/export?tbl=${encodeURIComponent(t.tbl)}&format=json`}>JSON</a>
                        </li>
                      ))}
                    </ul>
                  </li>
                ))}
              </ul>
            )}
          </Section>
          <Section title="Log" flush>
            <ul className="divide-y divide-cx-line">
              {((evs ?? []) as Ev[]).map((e) => (
                <li key={e.id} className="px-5 py-2.5 text-[13px]">
                  <span className="font-medium text-cx-text">{STEP[e.step] ?? e.step}</span>
                  <span className="text-cx-muted"> · {when(e.at)}{e.by_label ? ` · ${e.by_label}` : ""}</span>
                  {e.step === "closed" && <span className="block text-cx-text-2">Reason: {String(e.detail.reason ?? "")}</span>}
                  {(e.step === "archive_step_failed" || e.step === "archive_blocked") && <span className="block break-all text-cx-bad">{JSON.stringify(e.detail).slice(0, 400)}</span>}
                </li>
              ))}
            </ul>
          </Section>
        </div>
        <div className="space-y-4">
          <Section title="Restore" desc={c.status === "closed" ? `Opens it again for everyone, as it was. Archive due ${when(c.archive_after)}.` : c.status === "archived" ? "Its rows are in the archive database: our team brings them back with archive.sh restore on the server." : "Nothing to restore."}>
            {c.status === "closed" && (
              <ActForm action={restoreClosure} submit="Restore now" btn={btnPrimary}><input type="hidden" name="id" value={id} /></ActForm>
            )}
            {c.status === "archived" && <p className="font-mono text-[12px] text-cx-text-2">/srv/eternity/archive/archive.sh restore {id} --by &lt;your name&gt;</p>}
          </Section>
          {(c.status === "closed" || c.status === "archived") && (
            <Section title="Legal hold" desc="On hold, it is never archived (and an archived one is never removed). Use for a court order, audit or dispute.">
              <ActForm action={setLegalHold} submit={c.legal_hold ? "Lift hold" : "Put on hold"} btn={btnGhost} className="space-y-2">
                <input type="hidden" name="id" value={id} />
                <input type="hidden" name="hold" value={c.legal_hold ? "off" : "on"} />
                {!c.legal_hold && <div><label className={labelCls} htmlFor="h-note">Why</label><input id="h-note" name="note" className={inputCls} /></div>}
                {c.legal_hold && <p className="text-[13px] text-cx-text-2">On hold{c.legal_hold_note ? `: ${c.legal_hold_note}` : ""}</p>}
              </ActForm>
            </Section>
          )}
          {c.last_error && <Section title="Last problem"><p className="break-all text-[12.5px] text-cx-bad">{c.last_error}</p></Section>}
        </div>
      </div>
    </div>
  );
}
