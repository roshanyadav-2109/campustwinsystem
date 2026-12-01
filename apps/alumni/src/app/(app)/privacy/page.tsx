import { requireSetUp } from "@/lib/context";
import { loose } from "@/lib/loose";
import { fmtWhen } from "@/lib/format";
import { PageHeader, Section, Empty, Status, inputCls, labelCls, btnPrimary, btnGhost } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { setConsent, requestData } from "../engage-actions";

export const metadata = { title: "My privacy" };

const PURPOSES: [string, string, string][] = [
  ["directory", "Be listed in the alumni directory", "Other alumni can find your name, batch, programme and city. Turning this off removes you at once."],
  ["contact_sharing", "Share my email and phone with alumni who find me", "Turning this off closes both fields at once."],
  ["communications", "Receive newsletters and updates by email", "Email sending is switched off for now. When it is on, only people who said yes receive anything."],
  ["donor_recognition", "Show my name on donor walls", "Turning this off removes your name from recognition lists."],
  ["photo_use", "Use my photos in event albums and the yearbook", ""],
  ["leaderboard", "Appear on the engagement leaderboard", "Only shown if your institution has switched the leaderboard on."],
];

export default async function Privacy() {
  const { db, org, memberId } = await requireSetUp();
  if (!memberId) return <div><PageHeader title="My privacy" /><Section><Empty>Privacy choices are for verified alumni.</Empty></Section></div>;
  const l = loose(db);
  const [{ data: state }, { data: setting }, { data: reqs }] = await Promise.all([
    l.rpc("consent_state", { p_org: org.id }),
    l.from("privacy_setting").select("notice, notice_version, breach_contact").eq("org_id", org.id).maybeSingle(),
    l.from("data_request").select("id, kind, status, created_at, decision_note").eq("org_id", org.id).eq("member_id", memberId).order("id", { ascending: false }).limit(10),
  ]);
  const st = (state ?? {}) as Record<string, { granted: boolean; at: string }>;
  const requests = (reqs ?? []) as { id: number; kind: string; status: string; created_at: string; decision_note: string | null }[];
  const openErase = requests.some((r) => r.kind === "erase" && r.status === "open");
  return (
    <div className="max-w-3xl space-y-4">
      <PageHeader title="My privacy" sub="You decide what the institution and other alumni can see. Changes take effect at once." />
      {setting?.notice && <Section title="How your data is used"><p className="whitespace-pre-line text-[14px] leading-6 text-cx-text-2">{setting.notice}</p><p className="mt-2 text-[12px] text-cx-faint">Notice {setting.notice_version}{setting.breach_contact ? ` · Questions or a data problem: ${setting.breach_contact}` : ""}</p></Section>}
      <Section title="Your choices" flush>
        <ul className="divide-y divide-cx-line">
          {PURPOSES.map(([k, label, note]) => {
            const on = st[k]?.granted === true;
            return (
              <li key={k} className="flex items-center justify-between gap-4 px-5 py-3">
                <div className="min-w-0"><p className="text-[14px] text-cx-text">{label}</p>{note && <p className="text-[12.5px] text-cx-muted">{note}</p>}<p className="text-[12px] text-cx-faint">{st[k] ? `Last changed ${fmtWhen(st[k].at)}` : "Not chosen yet"}</p></div>
                <ActionForm action={setConsent} className="flex shrink-0 items-center gap-3">
                  <input type="hidden" name="purpose" value={k} /><input type="hidden" name="granted" value={on ? "no" : "yes"} />
                  <Status tone={on ? "ok" : "off"}>{on ? "Yes" : "No"}</Status><Submit className={btnGhost}>{on ? "Turn off" : "Turn on"}</Submit>
                </ActionForm>
              </li>
            );
          })}
        </ul>
      </Section>
      <Section title="Your data" desc="You can take a copy, or ask the office to erase your personal details.">
        <a href="/api/data-export?scope=me" className={btnPrimary}>Download my data (JSON)</a>
        <div className="mt-5 border-t border-cx-line pt-4">
          <ActionForm action={requestData} className="space-y-2">
            <input type="hidden" name="kind" value="erase" />
            <label htmlFor="er" className={labelCls}>Ask the office to erase my personal details</label>
            <textarea id="er" name="reason" rows={2} maxLength={500} placeholder="Why (optional)" className={inputCls} />
            <p className="text-[12.5px] text-cx-muted">Your profile, career, photo, messages and directory entry are removed. Donation records and receipts must be kept by law, so your name stays on those only. This cannot be undone.</p>
            <Submit className={btnGhost}>{openErase ? "Request already sent" : "Send erase request"}</Submit>
          </ActionForm>
        </div>
        {requests.length > 0 && <ul className="mt-4 space-y-1 text-[13px] text-cx-text-2">{requests.map((r) => <li key={r.id}>{r.kind === "erase" ? "Erase request" : "Export request"} · {fmtWhen(r.created_at)} · {r.status}{r.decision_note ? ` (${r.decision_note})` : ""}</li>)}</ul>}
      </Section>
    </div>
  );
}
