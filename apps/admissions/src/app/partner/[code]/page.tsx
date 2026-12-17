import { notFound } from "next/navigation";
import { CODE_RE, portalRpc, type PortalPublic } from "@/lib/portal";
import { partnerToken } from "@/lib/partner";
import { fmtDate } from "@/lib/format";
import { STAGE_NAME } from "@/lib/leads";
import { APP_STATUS } from "@/lib/portal";
import { AddStudent, PartnerSignIn } from "./forms";
import { partnerSignOut } from "./actions";

export const dynamic = "force-dynamic";
export const metadata = { title: "Partner portal", robots: { index: false } };

type Me = { name: string; firm: string | null; commission_kind: string; commission_value: number; commission_on: string; earned: number;
  students: { lead_no: string; name: string; programme: string | null; stage: string; added: string; application: string | null; offer: string | null; commission: number | null }[];
  programmes: { id: number; name: string }[] };
const OFFER: Record<string, string> = { waiting_approval: "Being approved", offered: "Offered", accepted: "Accepted", declined: "Declined", expired: "Expired", withdrawn: "Withdrawn", admitted: "Admitted" };
const card = "rounded-[10px] border border-cx-line bg-cx-card";

// The partner portal (1058): agents and consultants add students and see only their own students' progress and commission.
export default async function PartnerPortal({ params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  if (!CODE_RE.test(code)) notFound();
  const { data: pub } = await portalRpc<PortalPublic>("portal_public", { p_code: code });
  if (!pub) notFound();
  const token = await partnerToken();
  const me = token ? (await portalRpc<Me>("partner_me", { p_code: code, p_token: token })).data : null;
  return (
    <div className="min-h-dvh bg-cx-side">
      <header className="border-b border-cx-line bg-cx-card">
        <div className="mx-auto flex max-w-[960px] items-center justify-between gap-3 px-4 py-3">
          <div><p className="text-[12px] text-cx-muted">Partner portal</p><p className="text-[16px] font-semibold text-cx-text">{pub.name}</p></div>
          {me && <form action={partnerSignOut}><input type="hidden" name="code" value={code} /><button className="text-[13px] text-cx-muted hover:underline">Sign out</button></form>}
        </div>
      </header>
      <main className="mx-auto w-full max-w-[960px] space-y-6 px-4 py-8">
        {!me ? (
          <div className={`${card} mx-auto max-w-[420px] p-6`}><h1 className="mb-4 text-[18px] font-semibold text-cx-text">Sign in</h1><PartnerSignIn code={code} /></div>
        ) : (
          <>
            <div className="grid gap-px overflow-hidden rounded-lg border border-cx-line bg-cx-line sm:grid-cols-3">
              <div className="bg-cx-card px-5 py-4"><p className="text-[12.5px] text-cx-muted">Your students</p><p className="text-[24px] font-semibold text-cx-text">{me.students.length}</p></div>
              <div className="bg-cx-card px-5 py-4"><p className="text-[12.5px] text-cx-muted">Admitted</p><p className="text-[24px] font-semibold text-cx-text">{me.students.filter((s) => s.stage === "admitted").length}</p></div>
              <div className="bg-cx-card px-5 py-4"><p className="text-[12.5px] text-cx-muted">Commission earned</p><p className="text-[24px] font-semibold text-cx-text">₹{Number(me.earned).toLocaleString("en-IN")}</p>
                <p className="text-[12px] text-cx-faint">{me.commission_kind === "flat" ? `₹${Number(me.commission_value).toLocaleString("en-IN")}` : `${me.commission_value}% of the seat fee`} per student {me.commission_on === "admitted" ? "admitted" : "who applies"}. Paid by the institution, not here.</p></div>
            </div>
            <section className={`${card} p-5`}><h2 className="mb-3 text-[16px] font-semibold text-cx-text">Add a student</h2><AddStudent code={code} programmes={me.programmes} /></section>
            <section className={card}>
              <h2 className="border-b border-cx-line px-5 py-3.5 text-[16px] font-semibold text-cx-text">Your students</h2>
              {me.students.length ? (
                <div className="overflow-x-auto"><table className="w-full text-[13.5px]">
                  <thead><tr className="border-b border-cx-line text-left text-[12.5px] text-cx-muted"><th className="px-5 py-2.5 font-medium">Student</th><th className="px-3 py-2.5 font-medium">Stage</th><th className="px-3 py-2.5 font-medium">Application</th><th className="px-3 py-2.5 font-medium">Offer</th><th className="px-5 py-2.5 text-right font-medium">Commission</th></tr></thead>
                  <tbody className="divide-y divide-cx-line">{me.students.map((s) => (
                    <tr key={s.lead_no}><td className="px-5 py-2.5 text-cx-text">{s.name}<span className="block text-[12px] text-cx-muted">{s.lead_no} · {s.programme ?? ""} · added {fmtDate(s.added.slice(0, 10))}</span></td>
                      <td className="px-3 py-2.5 text-cx-text-2">{STAGE_NAME[s.stage] ?? s.stage}</td><td className="px-3 py-2.5 text-cx-text-2">{s.application ? APP_STATUS[s.application] ?? s.application : "Not yet"}</td>
                      <td className="px-3 py-2.5 text-cx-text-2">{s.offer ? OFFER[s.offer] ?? s.offer : ""}</td><td className="px-5 py-2.5 text-right tabular-nums text-cx-text-2">{s.commission != null ? `₹${Number(s.commission).toLocaleString("en-IN")}` : ""}</td></tr>
                  ))}</tbody></table></div>
              ) : <p className="px-5 py-8 text-center text-[13.5px] text-cx-muted">No students yet.</p>}
            </section>
          </>
        )}
        <p className="text-center text-[12px] text-cx-faint">Eternity Admissions</p>
      </main>
    </div>
  );
}
