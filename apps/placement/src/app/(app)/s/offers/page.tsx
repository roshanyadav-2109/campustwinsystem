import { headers } from "next/headers";
import { requireStudent } from "@/lib/context";
import { loose } from "@/lib/loose";
import { fileUrl } from "@/lib/files";
import { fmtDate, todayIST } from "@/lib/format";
import { BREAKUP, OFFER_KIND, OFFER_STATUS, lpa } from "@/lib/offer";
import { summary, type Rules } from "@/lib/policy";
import { PageHeader, Section, Empty, Status, inputCls, labelCls, btnPrimary, btnGhost, btnDanger, btnQuiet, linkCls } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { decideOffer, requestOptOut, withdrawOptOut } from "./actions";

export const metadata = { title: "My offers" };
export const dynamic = "force-dynamic";

type Offer = { id: number; kind: string; title: string; company: string; ctc_total: number | null; ctc_breakup: Record<string, number | string>; location: string | null;
  joining_date: string | null; offered_on: string; accept_by: string | null; status: string; status_reason: string | null; has_letter: boolean; letter_name: string | null; decided_at: string | null };
type Rq = { id: number; kind: string; reason: string; status: string; decision_note: string | null; created_at: string };

// The student's offers: accept or decline (the placement policy is checked again on acceptance), letters, the public check link,
// the policy in plain words, and asking to opt out of placements.
export default async function MyOffers() {
  const { db, org, studentId, readOnly } = await requireStudent();
  const l = loose(db);
  const [{ data: offers }, { data: pol }, { data: reqs }, { data: me }] = await Promise.all([
    l.rpc("my_offers", { p_org: org.id }),
    l.from("policy").select("name, rules, active_from").eq("org_id", org.id).eq("status", "active").lte("active_from", todayIST()).order("active_from", { ascending: false }).limit(1),
    l.from("opt_out_request").select("id, kind, reason, status, decision_note, created_at").eq("org_id", org.id).eq("student_id", studentId).order("created_at", { ascending: false }).limit(5),
    l.from("student").select("status").eq("org_id", org.id).eq("id", studentId).maybeSingle(),
  ]);
  const list = (offers ?? []) as Offer[];
  const policy = ((pol ?? []) as { name: string; rules: Rules }[])[0];
  const requests = (reqs ?? []) as Rq[];
  const myStatus = (me as { status: string } | null)?.status ?? "active";
  const pending = requests.find((r) => r.status === "pending");

  // what the policy would say for each open offer (the same check runs again when you accept)
  const open = list.filter((o) => o.status === "issued" && o.kind !== "internship");
  const checks = new Map<number, { allowed: boolean; reason: string }>();
  await Promise.all(open.map(async (o) => {
    const { data } = await l.rpc("policy_check", { p_student: studentId, p_ctc: o.ctc_total, p_kind: o.kind, p_exclude_offer: o.id });
    const c = (data ?? [])[0];
    if (c) checks.set(o.id, { allowed: c.allowed, reason: c.reason });
  }));
  const tokens = new Map<number, string>();
  await Promise.all(list.filter((o) => ["issued", "accepted", "joined"].includes(o.status)).map(async (o) => {
    const { data } = await l.rpc("offer_verify_token", { p_offer: o.id });
    if (typeof data === "string") tokens.set(o.id, data);
  }));
  const host = (await headers()).get("host");

  return (
    <div className="max-w-[900px] space-y-4">
      <PageHeader title="My offers" sub="Accept or decline here. Your institution's placement policy is checked when you accept." />
      {list.length ? list.map((o) => {
        const st = OFFER_STATUS[o.status];
        const c = checks.get(o.id);
        const parts = BREAKUP.filter(([k]) => o.ctc_breakup?.[k] != null);
        const tok = tokens.get(o.id);
        return (
          <Section key={o.id} title={`${o.company}: ${o.title}`} desc={`${OFFER_KIND[o.kind]} · offered ${fmtDate(o.offered_on)}`}
            right={<Status tone={st?.tone ?? "off"}>{st?.label ?? o.status}</Status>}>
            <dl className="grid gap-x-6 gap-y-2 text-[13.5px] md:grid-cols-3">
              <div><dt className="text-cx-muted">{o.kind === "internship" ? "Stipend per month" : "CTC per year"}</dt><dd className="text-cx-text">{lpa(o.ctc_total)}</dd></div>
              <div><dt className="text-cx-muted">Location</dt><dd className="text-cx-text">{o.location ?? "-"}</dd></div>
              <div><dt className="text-cx-muted">Joining</dt><dd className="text-cx-text">{fmtDate(o.joining_date) || "-"}</dd></div>
            </dl>
            {parts.length > 0 && <p className="mt-2 text-[13px] text-cx-text-2">{parts.map(([k, v]) => `${v} ${lpa(o.ctc_breakup[k] as number)}`).join(" · ")}{o.ctc_breakup?.benefits ? ` · ${String(o.ctc_breakup.benefits)}` : ""}</p>}
            {o.status_reason && <p className="mt-2 text-[13px] text-cx-muted">{o.status_reason}</p>}
            <div className="mt-3 flex flex-wrap items-center gap-4 text-[13px]">
              {o.has_letter && <a className={linkCls} href={fileUrl("offer_letter", o.id)}>{o.letter_name ?? "Offer letter"}</a>}
              {tok && host && <span className="text-cx-muted">Anyone can check this offer at <code className="break-all">{`https://${host}/v/${tok}`}</code></span>}
            </div>
            {o.status === "issued" && !readOnly && (
              <div className="mt-4 border-t border-cx-line pt-4">
                {o.accept_by && <p className="mb-2 text-[13px] text-cx-text-2">Decide by <b>{fmtDate(o.accept_by)}</b>; after that the offer expires.</p>}
                {c && <p className="mb-3 text-[13px]"><Status tone={c.allowed ? "ok" : "bad"}>{c.allowed ? "The policy allows you to accept" : "The policy does not allow you to accept"}</Status> <span className="text-cx-text-2">{c.reason}</span></p>}
                <ActionForm action={decideOffer} className="flex flex-wrap items-center gap-3">
                  <input type="hidden" name="id" value={o.id} />
                  <label className="flex items-center gap-2 text-[13.5px] text-cx-text-2"><input type="checkbox" name="confirm" value="yes" required /> I have read the offer and confirm my decision</label>
                  <button name="decision" value="accept" className={btnPrimary} disabled={c ? !c.allowed : false}>Accept</button>
                  <button name="decision" value="decline" className={btnDanger}>Decline</button>
                </ActionForm>
              </div>
            )}
          </Section>
        );
      }) : <Section><Empty>No offers yet. Offers you receive from campus drives appear here.</Empty></Section>}

      <Section title="Placement policy" desc={policy ? policy.name : "Defaults (the placement office has not set its own yet)"}>
        <ul className="list-disc space-y-1 pl-5 text-[13.5px] text-cx-text-2">{summary(policy?.rules).map((x) => <li key={x}>{x}</li>)}</ul>
      </Section>

      <Section title="Opting out of placements" desc="For example if you are going for higher studies or starting a venture. The placement office decides.">
        {pending ? (
          <div className="flex flex-wrap items-center gap-3 text-[13.5px] text-cx-text-2">
            <span>You asked to {pending.kind === "opt_in" ? "come back into placements" : "opt out"} on {fmtDate(pending.created_at.slice(0, 10))}: waiting for the office.</span>
            {!readOnly && <ActionForm action={withdrawOptOut}><input type="hidden" name="id" value={pending.id} /><Submit className={btnQuiet}>Withdraw</Submit></ActionForm>}
          </div>
        ) : !readOnly && (myStatus === "active" || myStatus === "opted_out") ? (
          <ActionForm action={requestOptOut} reset className="flex flex-wrap items-end gap-2">
            <input type="hidden" name="kind" value={myStatus === "opted_out" ? "opt_in" : "opt_out"} />
            <div className="min-w-[280px] flex-1"><label className={labelCls} htmlFor="oor">Reason</label><input id="oor" name="reason" required minLength={3} maxLength={1000} className={inputCls} /></div>
            <Submit className={btnGhost}>{myStatus === "opted_out" ? "Ask to come back into placements" : "Ask to opt out"}</Submit>
          </ActionForm>
        ) : <p className="text-[13.5px] text-cx-muted">{myStatus === "placed" ? "You are placed." : "Not available for your current status."}</p>}
        {requests.filter((r) => r.status !== "pending").slice(0, 3).map((r) => (
          <p key={r.id} className="mt-2 text-[12.5px] text-cx-muted">{fmtDate(r.created_at.slice(0, 10))}: {r.kind === "opt_in" ? "come back" : "opt out"}, {r.status}{r.decision_note ? ` (${r.decision_note})` : ""}</p>
        ))}
      </Section>
    </div>
  );
}
