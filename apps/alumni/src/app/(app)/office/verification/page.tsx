import Link from "next/link";
import { requireStaff } from "@/lib/context";
import { loose } from "@/lib/loose";
import { fmtDate } from "@/lib/format";
import { sweepSoon } from "@/lib/r2-queue";
import { PageHeader, Section, Empty, inputBase, btnPrimary, btnGhost, linkCls } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { declineClaim, mergeMembers, reviewProof, verifyMember } from "./actions";

export const metadata = { title: "Verification" };

type Pending = { id: number; full_name: string; email: string | null; batch_year: number | null; programme: string | null; roll_number: string | null; created_at: string };
type Claim = { id: number; member_id: number; proposed_email: string; code: string; attempts: number; expires_at: string };
type Proof = { id: number; member_id: number; kind: string; created_at: string };
type Dup = { a_id: number; b_id: number; a_name: string; b_name: string; batch_year: number | null; reason: string };

const reason = <input name="reason" maxLength={300} placeholder="Reason" aria-label="Reason" className={`${inputBase} w-44`} />;

// Everything waiting on the alumni office: requests to join, claims (the code is read out to the alumnus), documents, and duplicate records.
// A batch admin sees only the batches they manage (the database decides).
export default async function Verification() {
  const { db, org, isOfficeAdmin } = await requireStaff();
  const l = loose(db);
  if (isOfficeAdmin) await sweepSoon(db, org.id);
  const [pend, claims, proofs, dups] = await Promise.all([
    l.from("member").select("id, full_name, email, batch_year, programme, roll_number, created_at").eq("org_id", org.id).eq("status", "pending").is("merged_into", null).order("created_at").limit(100),
    l.from("claim").select("id, member_id, proposed_email, code, attempts, expires_at").eq("org_id", org.id).eq("status", "pending").gt("expires_at", new Date().toISOString()).order("id").limit(50),
    l.from("proof").select("id, member_id, kind, created_at").eq("org_id", org.id).eq("status", "pending").order("created_at").limit(50),
    isOfficeAdmin ? l.rpc("duplicate_candidates", { p_org: org.id }) : Promise.resolve({ data: [] }),
  ]);
  const ids = [...new Set([...(claims.data ?? []), ...(proofs.data ?? [])].map((x: { member_id: number }) => x.member_id))];
  const { data: names } = ids.length ? await l.from("member").select("id, full_name, batch_year").in("id", ids) : { data: [] };
  const nm = new Map<number, string>((names ?? []).map((m: { id: number; full_name: string; batch_year: number | null }) => [m.id, `${m.full_name}${m.batch_year ? `, batch ${m.batch_year}` : ""}`]));

  return (
    <div>
      <PageHeader title="Verification" sub="Check each request against your records"><Link href="/office/alumni" className={linkCls}>Alumni records</Link></PageHeader>
      <div className="space-y-4">
        <Section title={`Requests to join (${pend.data?.length ?? 0})`} flush>
          {(pend.data as Pending[] | null)?.length ? (
            <ul className="divide-y divide-cx-line">
              {(pend.data as Pending[]).map((m) => (
                <li key={m.id} className="grid gap-2 px-5 py-3 md:grid-cols-[minmax(0,1fr)_auto] md:items-center">
                  <div className="min-w-0 text-[14px]">
                    <Link href={`/office/alumni/${m.id}`} className={linkCls}>{m.full_name}</Link>
                    <span className="text-cx-muted">, batch {m.batch_year ?? "?"}{m.programme ? `, ${m.programme}` : ""}{m.roll_number ? `, roll ${m.roll_number}` : ""}</span>
                    <div className="text-[12.5px] text-cx-muted">asked {fmtDate(m.created_at)}</div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <ActionForm action={verifyMember}><input type="hidden" name="id" value={m.id} /><input type="hidden" name="decision" value="verified" /><Submit className={btnPrimary} pending="Verifying">Verify</Submit></ActionForm>
                    <ActionForm action={verifyMember} className="flex gap-2"><input type="hidden" name="id" value={m.id} /><input type="hidden" name="decision" value="rejected" />{reason}<Submit className={btnGhost} pending="Declining">Decline</Submit></ActionForm>
                  </div>
                </li>
              ))}
            </ul>
          ) : <Empty>Nobody is waiting.</Empty>}
        </Section>

        <Section title={`Claims of an existing record (${claims.data?.length ?? 0})`} desc="Someone says an old record is theirs and gave a new email. Read them this code once you are sure; they type it on the join page." flush>
          {(claims.data as Claim[] | null)?.length ? (
            <ul className="divide-y divide-cx-line">
              {(claims.data as Claim[]).map((c) => (
                <li key={c.id} className="flex flex-wrap items-center justify-between gap-2 px-5 py-3 text-[14px]">
                  <span><Link href={`/office/alumni/${c.member_id}`} className={linkCls}>{nm.get(c.member_id) ?? `Record ${c.member_id}`}</Link><span className="block text-[12.5px] text-cx-muted">new email {c.proposed_email}, until {fmtDate(c.expires_at)}, {c.attempts} wrong tries</span></span>
                  <span className="flex items-center gap-3"><span className="font-mono text-[16px] tracking-widest text-cx-text">{c.code}</span>
                    <ActionForm action={declineClaim} className="flex gap-2"><input type="hidden" name="id" value={c.id} />{reason}<Submit className={btnGhost} pending="Declining">Decline</Submit></ActionForm></span>
                </li>
              ))}
            </ul>
          ) : <Empty>No open claims.</Empty>}
        </Section>

        <Section title={`Documents to check (${proofs.data?.length ?? 0})`} flush>
          {(proofs.data as Proof[] | null)?.length ? (
            <ul className="divide-y divide-cx-line">
              {(proofs.data as Proof[]).map((p) => (
                <li key={p.id} className="flex flex-wrap items-center justify-between gap-2 px-5 py-3 text-[14px]">
                  <span><Link href={`/office/alumni/${p.member_id}`} className={linkCls}>{nm.get(p.member_id) ?? `Record ${p.member_id}`}</Link>
                    <span className="block text-[12.5px] text-cx-muted">{p.kind === "degree" ? "Degree or marksheet" : p.kind === "id_card" ? "Old ID card" : "Document"}, {fmtDate(p.created_at)}, <a href={`/api/files?kind=proof&id=${p.id}`} target="_blank" rel="noreferrer" className="text-cx-link hover:underline">open (logged)</a></span></span>
                  <span className="flex gap-2">
                    <ActionForm action={reviewProof}><input type="hidden" name="id" value={p.id} /><input type="hidden" name="decision" value="accepted" /><Submit className={btnPrimary} pending="Saving">Accept and verify</Submit></ActionForm>
                    <ActionForm action={reviewProof} className="flex gap-2"><input type="hidden" name="id" value={p.id} /><input type="hidden" name="decision" value="rejected" />{reason}<Submit className={btnGhost} pending="Saving">Not accepted</Submit></ActionForm>
                  </span>
                </li>
              ))}
            </ul>
          ) : <Empty>No documents waiting.</Empty>}
        </Section>

        {isOfficeAdmin && (
          <Section title={`Possible duplicates (${dups.data?.length ?? 0})`} desc="Merging keeps one record and hides the other; linked items move across where they can." flush>
            {(dups.data as Dup[] | null)?.length ? (
              <ul className="divide-y divide-cx-line">
                {(dups.data as Dup[]).map((d) => (
                  <li key={`${d.a_id}-${d.b_id}`} className="flex flex-wrap items-center justify-between gap-2 px-5 py-3 text-[14px]">
                    <span><Link href={`/office/alumni/${d.a_id}`} className={linkCls}>{d.a_name}</Link> and <Link href={`/office/alumni/${d.b_id}`} className={linkCls}>{d.b_name}</Link>
                      <span className="block text-[12.5px] text-cx-muted">Batch {d.batch_year ?? "?"}: {d.reason}</span></span>
                    <span className="flex gap-2">
                      <ActionForm action={mergeMembers}><input type="hidden" name="keep" value={d.a_id} /><input type="hidden" name="drop" value={d.b_id} /><Submit className={btnGhost} pending="Merging">Keep record {d.a_id}</Submit></ActionForm>
                      <ActionForm action={mergeMembers}><input type="hidden" name="keep" value={d.b_id} /><input type="hidden" name="drop" value={d.a_id} /><Submit className={btnGhost} pending="Merging">Keep record {d.b_id}</Submit></ActionForm>
                    </span>
                  </li>
                ))}
              </ul>
            ) : <Empty>No duplicates found.</Empty>}
          </Section>
        )}
      </div>
    </div>
  );
}
