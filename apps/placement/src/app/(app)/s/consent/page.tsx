import { requireStudent } from "@/lib/context";
import { loose } from "@/lib/loose";
import { fmtWhen } from "@/lib/format";
import { CONSENT_SCOPES, DATA_REQUEST_KIND, DATA_REQUEST_STATUS } from "@/lib/consent";
import { PageHeader, Section, Empty, Status, Table, td, inputCls, labelCls, btnGhost, btnQuiet, linkCls } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { askData, setConsent } from "./actions";

export const metadata = { title: "Sharing and privacy" };
export const dynamic = "force-dynamic";

type D = { drive_id: number; drive: string; company: string; status: string; open_to_recruiters: boolean; profile_share: boolean; resume_share: boolean; contact_share: boolean; changed_at: string | null };
type Log = { drive: string; scope: string; status: string; version: string; at: string };
type Req = { id: number; kind: string; status: string; decision_note: string | null; created_at: string };
const SCOPE_LABEL: Record<string, string> = Object.fromEntries(CONSENT_SCOPES.map((s) => [s.code, s.label]));

export default async function StudentConsent() {
  const c = await requireStudent();
  const L = loose(c.db);
  const [drives, log, notice, reqs] = await Promise.all([
    L.rpc("my_consents", { p_org: c.org.id }),
    L.rpc("my_consent_log", { p_org: c.org.id }),
    L.from("privacy_setting").select("notice, notice_version, breach_contact").eq("org_id", c.org.id).maybeSingle(),
    L.from("data_request").select("id, kind, status, decision_note, created_at").eq("org_id", c.org.id).order("id", { ascending: false }).limit(20),
  ]);
  const ds = (drives.data ?? []) as D[];
  const lg = (log.data ?? []) as Log[];
  const rs = (reqs.data ?? []) as Req[];
  return (
    <div className="max-w-[900px] space-y-4">
      <PageHeader title="Sharing and privacy" sub="You decide, drive by drive, what each company may see. Withdrawing works at once. The placement office always sees your record." />
      <Section title="What you share with companies" flush>
        {ds.length ? (
          <ul className="divide-y divide-cx-line">
            {ds.map((d) => (
              <li key={d.drive_id} className="px-5 py-3">
                <p className="text-[14px] font-medium text-cx-text">{d.company}{d.drive !== d.company ? ` · ${d.drive}` : ""}</p>
                <p className="text-[12.5px] text-cx-muted">{d.open_to_recruiters ? "The company's recruiters can use this portal for this drive." : "The company's recruiters cannot see this drive yet."}{d.changed_at ? ` Last changed ${fmtWhen(d.changed_at)}.` : ""}</p>
                <div className="mt-2 space-y-1.5">
                  {CONSENT_SCOPES.map((s) => {
                    const on = d[s.code];
                    const blocked = s.code !== "profile_share" && !d.profile_share && !on;
                    return (
                      <div key={s.code} className="flex flex-wrap items-center justify-between gap-2 text-[13.5px]">
                        <span><Status tone={on ? "ok" : "off"}>{on ? "Shared" : "Not shared"}</Status> <span className="text-cx-text">{s.label}</span><span className="block text-[12.5px] text-cx-muted">{s.note}</span></span>
                        <ActionForm action={setConsent}><input type="hidden" name="drive" value={d.drive_id} /><input type="hidden" name="scope" value={s.code} /><input type="hidden" name="on" value={on ? "0" : "1"} />
                          <Submit className={on ? btnQuiet : btnGhost}>{on ? "Withdraw" : blocked ? "Share (also shares profile)" : "Share"}</Submit></ActionForm>
                      </div>
                    );
                  })}
                </div>
              </li>
            ))}
          </ul>
        ) : <Empty>Drives you apply to appear here.</Empty>}
      </Section>
      {notice.data?.notice && (
        <Section title={`Privacy notice (version ${notice.data.notice_version})`}>
          <p className="whitespace-pre-line text-[13.5px] text-cx-text-2">{notice.data.notice}</p>
          {notice.data.breach_contact && <p className="mt-2 text-[13px] text-cx-muted">Questions or concerns: {notice.data.breach_contact}</p>}
        </Section>
      )}
      <Section title="Your data">
        <p className="text-[13.5px] text-cx-text-2"><a href="/api/data-export?mine=1" className={linkCls}>Download a copy of your data</a> (JSON file: record, profile, resumes, applications, offers, consent history, training and tests).</p>
        <ActionForm action={askData} reset className="mt-3 grid gap-3 md:grid-cols-3">
          <div><label htmlFor="dk" className={labelCls}>Ask the placement office to</label><select id="dk" name="kind" className={inputCls}><option value="erase">Erase my data</option><option value="export">Send me a copy</option></select></div>
          <div className="md:col-span-2"><label htmlFor="dr" className={labelCls}>Reason (optional)</label><input id="dr" name="reason" maxLength={500} className={inputCls} /></div>
          <div><Submit className={btnGhost}>Send request</Submit></div>
        </ActionForm>
        <p className="mt-2 text-[12.5px] text-cx-muted">Erasure removes your name, contact, marks, documents and resumes. Counts the institution must report (placed, programme, batch) stay, without your name.</p>
        {rs.length > 0 && (
          <Table head={[{ label: "Request" }, { label: "Sent" }, { label: "Status" }]}>
            {rs.map((r) => <tr key={r.id}><td className={td}>{DATA_REQUEST_KIND[r.kind] ?? r.kind}</td><td className={td}>{fmtWhen(r.created_at)}</td><td className={td}>{DATA_REQUEST_STATUS[r.status] ?? r.status}{r.decision_note ? ` · ${r.decision_note}` : ""}</td></tr>)}
          </Table>
        )}
      </Section>
      {lg.length > 0 && (
        <Section title="History of your choices" flush>
          <Table head={[{ label: "When" }, { label: "Drive" }, { label: "What" }, { label: "Choice" }]}>
            {lg.map((x, i) => <tr key={i}><td className={td}>{fmtWhen(x.at)}</td><td className={td}>{x.drive}</td><td className={td}>{SCOPE_LABEL[x.scope] ?? x.scope}</td><td className={td}>{x.status === "granted" ? "Shared" : "Withdrawn"} ({x.version})</td></tr>)}
          </Table>
        </Section>
      )}
    </div>
  );
}
