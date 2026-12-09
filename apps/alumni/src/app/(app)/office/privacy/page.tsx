import { requireAdmin } from "@/lib/context";
import { loose } from "@/lib/loose";
import { fmtWhen } from "@/lib/format";
import { PageHeader, Section, Empty, inputCls, labelCls, btnPrimary, btnGhost, Status } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { savePrivacy, decideData } from "../../engage-actions";

export const metadata = { title: "Privacy and data" };

export default async function OfficePrivacy() {
  const { db, org } = await requireAdmin();
  const l = loose(db);
  const [{ data: s }, { data: reqs }] = await Promise.all([
    l.from("privacy_setting").select("notice, notice_version, breach_contact, retention_months").eq("org_id", org.id).maybeSingle(),
    l.from("data_request").select("id, member_id, kind, status, reason, created_at, decided_at, decision_note").eq("org_id", org.id).order("id", { ascending: false }).limit(60),
  ]);
  const rows = (reqs ?? []) as { id: number; member_id: number; kind: string; status: string; reason: string | null; created_at: string; decision_note: string | null }[];
  const names = new Map<number, string>();
  if (rows.length) {
    const { data } = await l.from("member").select("id, full_name").in("id", [...new Set(rows.map((r) => r.member_id))]);
    for (const m of (data ?? []) as { id: number; full_name: string }[]) names.set(m.id, m.full_name);
  }
  return (
    <div className="space-y-4">
      <PageHeader title="Privacy and data" keep sub="Notice, retention and data requests under the data protection law. Have your counsel review the wording." />
      <Section title="Notice and retention">
        <ActionForm action={savePrivacy} className="space-y-3">
          <div><label htmlFor="notice" className={labelCls}>Privacy notice shown to alumni</label><textarea id="notice" name="notice" rows={7} maxLength={8000} defaultValue={s?.notice ?? ""} className={inputCls} placeholder="What you collect, why, who sees it, how long you keep it, and how to withdraw or complain." /></div>
          <div className="grid gap-3 md:grid-cols-2">
            <div><label htmlFor="breach" className={labelCls}>Contact for questions or a data problem</label><input id="breach" name="breach" maxLength={200} defaultValue={s?.breach_contact ?? ""} className={inputCls} /></div>
            <div><label htmlFor="ret" className={labelCls}>Keep records of people who never became alumni for (months)</label><input id="ret" name="retention" type="number" min={12} max={240} defaultValue={s?.retention_months ?? 84} className={inputCls} /></div>
          </div>
          <label className="flex items-center gap-2 text-[13.5px]"><input type="checkbox" name="bump" /> The wording changed: raise the notice version (now {s?.notice_version ?? "v1"})</label>
          <Submit className={btnPrimary}>Save</Submit>
        </ActionForm>
        <p className="mt-3 text-[12.5px] text-cx-muted">Each night, pending or rejected records older than the retention period (with no donations) are anonymised. Notifications read more than 6 months ago and old delivery logs are cleared.</p>
      </Section>
      <Section title="Data requests" keep desc="Erasure removes personal details and community content. Donation rows and receipts stay, with the donor's name, because the law requires them." flush>
        {rows.length ? (
          <ul className="divide-y divide-cx-line">
            {rows.map((r) => (
              <li key={r.id} className="px-5 py-3">
                <p className="text-[14px] text-cx-text">{r.kind === "erase" ? "Erase" : "Export"}: {names.get(r.member_id) ?? `#${r.member_id}`} <Status tone={r.status === "open" ? "warn" : r.status === "done" ? "ok" : "off"}>{r.status}</Status></p>
                <p className="text-[12.5px] text-cx-muted">{fmtWhen(r.created_at)}{r.reason ? ` · ${r.reason}` : ""}{r.decision_note ? ` · ${r.decision_note}` : ""}</p>
                {r.status === "open" && (
                  <div className="mt-2 flex flex-wrap items-end gap-2">
                    <ActionForm action={decideData}><input type="hidden" name="id" value={r.id} /><input type="hidden" name="decision" value="approve" /><Submit className={btnPrimary}>{r.kind === "erase" ? "Erase now" : "Mark done"}</Submit></ActionForm>
                    <ActionForm action={decideData} className="flex items-end gap-2"><input type="hidden" name="id" value={r.id} /><input type="hidden" name="decision" value="refuse" /><label className="inline-flex items-center gap-1.5 text-[12.5px] text-cx-muted">Reason for refusing <input name="note" required placeholder="Reason for refusing" maxLength={500} className={inputCls} /></label><Submit className={btnGhost}>Refuse</Submit></ActionForm>
                  </div>
                )}
              </li>
            ))}
          </ul>
        ) : <Empty>No requests.</Empty>}
      </Section>
      <Section title="Export everything" keep desc="Whole-organisation export, one table at a time, as JSON pages of 500 rows. Every export is logged.">
        <div className="flex flex-wrap gap-2">
          {["member", "donation", "event", "registration", "post", "job", "chapter", "membership", "survey", "contribution", "career", "study"].map((t) => <a key={t} href={`/api/data-export?scope=org&table=${t}`} className={btnGhost}>{t}</a>)}
        </div>
      </Section>
    </div>
  );
}
