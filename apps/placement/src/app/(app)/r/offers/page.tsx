import { requireRecruiter } from "@/lib/context";
import { loose } from "@/lib/loose";
import { fmtDate, inr } from "@/lib/format";
import { fileUrl } from "@/lib/files";
import { PageHeader, Section, Empty, Status, Table, td, inputBase, inputCls, labelCls, btnGhost, btnPrimary, linkCls } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { convertPpo, internFeedback } from "../actions";
import { LetterUpload } from "../../office/offers/letter-upload";

export const metadata = { title: "Offers and interns" };
export const dynamic = "force-dynamic";

type Offer = { id: number; student_name: string; programme: string | null; kind: string; title: string; ctc_total: number | null; location: string | null;
  joining_date: string | null; offered_on: string; accept_by: string | null; status: string; has_letter: boolean };
type Intern = { id: number; student_name: string; programme: string | null; title: string; stipend: number | null; start_on: string | null; end_on: string | null;
  status: string; mentor: string | null; feedback: Record<string, unknown> | null; ppo_offer_id: number | null };
const tone = (s: string) => (s === "accepted" || s === "joined" ? "ok" : s === "issued" ? "warn" : s === "declined" || s === "revoked" || s === "reneged" ? "bad" : "off") as "ok" | "warn" | "bad" | "off";
const RATINGS = ["technical", "communication", "teamwork", "punctuality", "overall"];

export default async function RecruiterOffers() {
  const c = await requireRecruiter();
  const L = loose(c.db);
  const home = await L.rpc("r_home", { p_org: c.org.id });
  const company = home.data?.company?.id as number | undefined;
  if (!company) return <Empty>Your recruiter access is not active.</Empty>;
  const [offers, interns] = await Promise.all([
    L.rpc("recruiter_offers", { p_org: c.org.id, p_company: company }),
    L.rpc("recruiter_internships", { p_org: c.org.id, p_company: company }),
  ]);
  const os = (offers.data ?? []) as Offer[];
  const canOffer = !!home.data?.can?.offers;
  const is = (interns.data ?? []) as Intern[];
  return (
    <div className="max-w-[1100px] space-y-4">
      <PageHeader title="Offers and interns" sub={home.data?.can?.offers ? "Record an offer from an applicant's page. Students accept or decline in the app." : "The placement office records offers; you see their state here."} />
      <Section title="Offers" flush>
        {os.length ? (
          <Table head={[{ label: "Student" }, { label: "Role" }, { label: "CTC", right: true }, { label: "Offered" }, { label: "Answer by" }, { label: "Letter" }, { label: "Status" }]}>
            {os.map((o) => (
              <tr key={o.id}><td className={td}>{o.student_name}<div className="text-[12.5px] text-cx-muted">{o.programme}</div></td><td className={td}>{o.title}</td>
                <td className={td + " text-right"}>{o.ctc_total != null ? inr(o.ctc_total) : ""}</td><td className={td}>{fmtDate(o.offered_on)}</td><td className={td}>{fmtDate(o.accept_by)}</td>
                <td className={td}>{o.has_letter && <a href={fileUrl("offer_letter", o.id)} className={linkCls}>Letter</a>}
                  {canOffer && ["issued", "accepted"].includes(o.status) && <LetterUpload kind="offer" id={o.id} label={o.has_letter ? "Replace letter" : "Add letter (PDF)"} />}</td>
                <td className={td}><Status tone={tone(o.status)}>{o.status}</Status></td></tr>
            ))}
          </Table>
        ) : <Empty>No offers yet.</Empty>}
      </Section>
      <Section title="Interns" flush>
        {is.length ? (
          <ul className="divide-y divide-cx-line">
            {is.map((i) => (
              <li key={i.id} className="px-5 py-3">
                <p className="text-[14px] font-medium text-cx-text">{i.student_name} · {i.title}</p>
                <p className="text-[12.5px] text-cx-muted">{[fmtDate(i.start_on), fmtDate(i.end_on)].filter(Boolean).join(" to ")}{i.stipend != null ? ` · ${inr(i.stipend)} a month` : ""} · {i.status}{i.mentor ? ` · mentor ${i.mentor}` : ""}</p>
                <details className="mt-2">
                  <summary className="cursor-pointer text-[13px] text-cx-link">{i.feedback ? "Change feedback" : "Give feedback"}</summary>
                  <ActionForm action={internFeedback} className="mt-2 grid gap-3 md:grid-cols-5">
                    <input type="hidden" name="id" value={i.id} />
                    {RATINGS.map((k) => (
                      <div key={k}><label htmlFor={`${k}${i.id}`} className={labelCls}>{k[0].toUpperCase() + k.slice(1)} (1 to 5)</label>
                        <select id={`${k}${i.id}`} name={k} defaultValue={String(i.feedback?.[k] ?? "")} className={inputBase}><option value="">—</option>{[1, 2, 3, 4, 5].map((n) => <option key={n} value={n}>{n}</option>)}</select></div>
                    ))}
                    <div className="md:col-span-5"><label htmlFor={`s${i.id}`} className={labelCls}>Strengths</label><textarea id={`s${i.id}`} name="strengths" rows={2} maxLength={2000} defaultValue={String(i.feedback?.strengths ?? "")} className={inputCls} /></div>
                    <div className="md:col-span-5"><label htmlFor={`m${i.id}`} className={labelCls}>Could improve</label><textarea id={`m${i.id}`} name="improve" rows={2} maxLength={2000} defaultValue={String(i.feedback?.improve ?? "")} className={inputCls} /></div>
                    <label className="flex items-center gap-2 text-[13.5px] md:col-span-3"><input type="checkbox" name="would_hire" value="1" defaultChecked={!!i.feedback?.would_hire} /> We would hire this intern</label>
                    <div><Submit className={btnGhost}>Save feedback</Submit></div>
                  </ActionForm>
                </details>
                {canOffer && !i.ppo_offer_id && i.status !== "terminated" && (
                  <details className="mt-2">
                    <summary className="cursor-pointer text-[13px] text-cx-link">Make a pre-placement offer</summary>
                    <ActionForm action={convertPpo} className="mt-2 grid gap-3 md:grid-cols-3">
                      <input type="hidden" name="id" value={i.id} />
                      <div><label htmlFor={`pt${i.id}`} className={labelCls}>Role</label><input id={`pt${i.id}`} name="title" defaultValue={i.title} maxLength={150} className={inputCls} /></div>
                      <div><label htmlFor={`pc${i.id}`} className={labelCls}>CTC (₹ a year)</label><input id={`pc${i.id}`} name="ctc" inputMode="numeric" required className={inputCls} /></div>
                      <div><label htmlFor={`pl${i.id}`} className={labelCls}>Location</label><input id={`pl${i.id}`} name="location" maxLength={150} className={inputCls} /></div>
                      <div><label htmlFor={`pj${i.id}`} className={labelCls}>Joining date</label><input id={`pj${i.id}`} name="joining" type="date" className={inputCls} /></div>
                      <div><label htmlFor={`pa${i.id}`} className={labelCls}>Answer by</label><input id={`pa${i.id}`} name="accept_by" type="date" className={inputCls} /></div>
                      <div className="flex items-end"><Submit className={btnPrimary}>Record PPO</Submit></div>
                    </ActionForm>
                  </details>
                )}
                {i.ppo_offer_id && <p className="mt-1 text-[13px] text-cx-muted">Pre-placement offer made.</p>}
              </li>
            ))}
          </ul>
        ) : <Empty>No interns recorded.</Empty>}
      </Section>
    </div>
  );
}
