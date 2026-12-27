import Link from "next/link";
import { notFound } from "next/navigation";
import { requireStaff } from "@/lib/context";
import { coreService } from "@/lib/auth/service";
import { PersonAccess } from "@/components/person-access";
import { fmtDate, inr } from "@/lib/format";
import { PageHeader, Section, Empty, inputCls, labelCls, btnPrimary, linkCls, Status } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { ProfileFields } from "@/components/profile-fields";
import { updateAlumnus } from "../../../actions";
import { loose } from "@/lib/loose";
import { VERIFIED_VIA } from "@/lib/directory";
import { verifyMember } from "../../verification/actions";
import { inputBase, btnGhost } from "@/components/ui";
import { DetailsForm } from "@/components/import/details-form";

export const metadata = { title: "Alumnus" };

export default async function AlumnusRecord({ params }: { params: Promise<{ id: string }> }) {
  const { db, org, isAdmin, userId } = await requireStaff();
  const { id: raw } = await params;
  if (!/^\d+$/.test(raw)) notFound();
  const id = Number(raw);
  const { data: m } = await loose(db).from("member").select("*").eq("org_id", org.id).eq("id", id).maybeSingle() as { data: (Record<string, unknown> & { id: number; full_name: string; status: string; user_id: string | null; source: string; created_at: string; email: string | null; show_in_directory: boolean; batch_year: number | null; roll_number: string | null; verified_via: string | null; merged_into: number | null }) | null };
  if (!m) notFound();
  // The record shows email and phone, so opening it is a logged reveal (once per ten minutes per person).
  await loose(db).rpc("reveal_contact", { p_org: org.id, p_member: id });
  const [{ data: vlog }, { data: proofs }, { data: career }, { data: card }] = await Promise.all([
    loose(db).from("verification_log").select("decision, via, reason, at").eq("member_id", id).order("at", { ascending: false }).limit(10),
    loose(db).from("proof").select("id, kind, status, created_at").eq("member_id", id).order("created_at", { ascending: false }).limit(10),
    loose(db).from("career").select("id, company, title, is_current").eq("member_id", id).order("is_current", { ascending: false }).limit(5),
    loose(db).from("id_card").select("serial, valid_until, status").eq("member_id", id).eq("status", "active").maybeSingle(),
  ]);
  const { data: details } = await loose(db).from("member_detail").select("id, heading, value").eq("org_id", org.id).eq("member_id", id).order("id");
  const { data: gifts } = await db.from("donation").select("id, amount, donated_on, receipt_number, status").eq("member_id", id).order("donated_on", { ascending: false });

  const { data: st } = m.user_id && isAdmin && m.user_id !== userId ? await coreService().rpc("app_person_state", { p_users: [m.user_id] }) : { data: null };
  const login = ((st ?? []) as { has_password: boolean; totp: number; passkeys: number; via_provider: boolean }[])[0];
  return (
    <div>
      <PageHeader title={m.full_name} keep sub={<Status tone={m.status === "verified" ? "ok" : m.status === "pending" ? "warn" : "off"}>{m.status === "verified" ? (m.user_id ? "Verified, has signed in" : "Verified, not signed in yet") : m.status === "pending" ? "Waiting for review" : "Declined"}</Status>} />
      <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_360px]">
        <Section title="Record">
          <ActionForm action={updateAlumnus} className="space-y-4">
            <input type="hidden" name="id" value={m.id} />
            <div className="grid gap-4 sm:grid-cols-2">
              <div><label htmlFor="full_name" className={labelCls}>Full name</label><input id="full_name" name="full_name" required maxLength={150} defaultValue={m.full_name} className={inputCls} /></div>
              <div><label htmlFor="email" className={labelCls}>Email</label><input id="email" name="email" type="email" defaultValue={m.email ?? ""} className={inputCls} /></div>
              <div><label htmlFor="batch_year" className={labelCls}>Batch</label><input id="batch_year" name="batch_year" type="number" min={1900} max={2100} defaultValue={m.batch_year ?? ""} className={inputCls} /></div>
              <div><label htmlFor="roll_number" className={labelCls}>Roll number</label><input id="roll_number" name="roll_number" maxLength={40} defaultValue={m.roll_number ?? ""} className={inputCls} /></div>
            </div>
            <ProfileFields v={m as never} />
            <div className="grid gap-4 border-t border-cx-line pt-4 sm:grid-cols-2">
              <div>
                <label htmlFor="status" className={labelCls}>Status</label>
                <select id="status" name="status" defaultValue={m.status} className={inputCls}>
                  <option value="verified">Verified</option><option value="pending">Waiting for review</option><option value="rejected">Declined</option>
                </select>
              </div>
              <label className="flex items-end gap-2 pb-2 text-[13.5px] text-cx-text-2"><input type="checkbox" name="show_in_directory" defaultChecked={m.show_in_directory} className="h-4 w-4 accent-cx-text" /> Listed in the directory</label>
            </div>
            <Submit className={btnPrimary}>Save</Submit>
          </ActionForm>
          <p className="mt-3 text-[12.5px] text-cx-muted">Added {fmtDate(m.created_at)} {m.source === "self" ? "through the join link" : m.source === "import" ? "by import" : "by the alumni office"}.</p>
        </Section>
        {login && m.user_id && (
          <Section title="Sign-in help" desc="For the alumni office admin">
            <PersonAccess userId={m.user_id} hasPassword={login.has_password} steps={login.totp + login.passkeys} viaProvider={login.via_provider} />
          </Section>
        )}
        <Section title="Verification" keep desc={m.verified_via ? `Verified by: ${VERIFIED_VIA[m.verified_via] ?? m.verified_via}` : undefined}>
          {m.merged_into && <p className="mb-2 text-[13px] text-cx-bad">This record was merged into record {m.merged_into}.</p>}
          <div className="flex flex-wrap gap-2">
            {m.status !== "verified" && <ActionForm action={verifyMember}><input type="hidden" name="id" value={m.id} /><input type="hidden" name="decision" value="verified" /><Submit className={btnPrimary} pending="Verifying">Verify</Submit></ActionForm>}
            {m.status !== "rejected" && <ActionForm action={verifyMember} className="flex gap-2"><input type="hidden" name="id" value={m.id} /><input type="hidden" name="decision" value="rejected" /><label className="inline-flex items-center gap-1.5 text-[12.5px] text-cx-muted">Reason <input name="reason" required maxLength={300} placeholder="Reason" aria-label="Reason" className={`${inputBase} w-44`} /></label><Submit className={btnGhost} pending="Declining">Decline</Submit></ActionForm>}
          </div>
          {!!vlog?.length && <ul className="mt-3 space-y-1 text-[12.5px] text-cx-muted">{vlog.map((v: { decision: string; via: string | null; reason: string | null; at: string }, i: number) => <li key={i}>{fmtDate(v.at.slice(0, 10))}: {v.decision}{v.via ? ` (${VERIFIED_VIA[v.via] ?? v.via})` : ""}{v.reason ? `, ${v.reason}` : ""}</li>)}</ul>}
          {!!proofs?.length && <ul className="mt-3 space-y-1 text-[13px]">{proofs.map((p: { id: number; kind: string; status: string }) => <li key={p.id}><a href={`/api/files?kind=proof&id=${p.id}`} target="_blank" rel="noreferrer" className={linkCls}>{p.kind === "degree" ? "Degree or marksheet" : p.kind === "id_card" ? "Old ID card" : "Document"}</a> <span className="text-cx-muted">({p.status})</span></li>)}</ul>}
        </Section>
        <Section title="Career and card">
          {career?.length ? <ul className="space-y-1 text-[13.5px] text-cx-text-2">{career.map((c: { id: number; company: string; title: string | null; is_current: boolean }) => <li key={c.id}>{[c.title, c.company].filter(Boolean).join(", ")}{c.is_current ? " (now)" : ""}</li>)}</ul> : <p className="text-[13.5px] text-cx-muted">No career entries.</p>}
          <p className="mt-3 text-[13px] text-cx-muted">{card ? `ID card ${card.serial}, valid until ${fmtDate(card.valid_until)}` : "No ID card issued."}</p>
        </Section>
        <Section title="Giving" right={<Link href={`/office/donations?member=${m.id}`} className={linkCls}>Record a donation</Link>} flush>
          {gifts?.length ? (
            <ul className="divide-y divide-cx-line">
              {gifts.map((g) => (
                <li key={g.id} className="flex justify-between px-5 py-2.5 text-[14px]">
                  <span><Link href={`/giving/receipt/${g.id}`} className={linkCls}>{inr(g.amount)}</Link><span className="block text-[12.5px] text-cx-muted">{fmtDate(g.donated_on)}{g.status === "cancelled" ? ", cancelled" : ""}</span></span>
                  <span className="text-[12.5px] text-cx-muted">{g.receipt_number ?? "No 80G"}</span>
                </li>
              ))}
            </ul>
          ) : <Empty>No gifts recorded.</Empty>}
        </Section>
      </div>
      {!!details?.length && <DetailsForm record={m.id} rows={details} canEdit={isAdmin} />}
    </div>
  );
}
