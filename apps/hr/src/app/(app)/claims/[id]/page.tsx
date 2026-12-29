import Link from "next/link";
import { notFound } from "next/navigation";
import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { fmtDate, todayIST } from "@/lib/format";
import { inr, monthLabel } from "@/lib/payroll";
import { CLAIM_STATUS, PAY_STATE, claimTone, type ClaimType } from "@/lib/flow";
import { PageHeader, Section, Status, Table, td, inputCls, labelCls, btnPrimary, btnGhost, btnDanger, linkCls } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { cancelClaim, decideClaim, unqueueClaim } from "../actions";
import { ClaimForm } from "../claim-form";

export const metadata = { title: "Claim" };
export const dynamic = "force-dynamic";

type Line = { id: number; type_id: number; type: string; spent_on: string; description: string; amount: number; has_receipt: boolean; receipt_key: string | null; receipt_type: string | null };
type Claim = {
  id: number; employee: string; code: string; status: string; purpose: string; total: number; pay_state: string | null; queued_month: string | null;
  reject_note: string | null; l1_note: string | null; l2_note: string | null; own: boolean; can_decide: boolean; lines: Line[];
};

export default async function ClaimPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^\d+$/.test(id)) notFound();
  const ctx = await getCtx();
  const db = loose(ctx.db);
  const { data } = await db.rpc("claim_get", { p_claim: Number(id) });
  if (!data) notFound();
  const c = data as Claim;
  const canPick = ctx.roles.includes("payroll") || ctx.roles.includes("hr_head");
  let types: ClaimType[] = [];
  if (c.own && c.status === "draft") types = ((await db.rpc("claim_types", { p_org: ctx.org.id })).data ?? []) as ClaimType[];

  return (
    <div className="max-w-[900px] space-y-5">
      <PageHeader show title={c.purpose} sub={`Claim #${c.id}${c.own ? "" : `, ${c.employee} (${c.code})`}`}>
        <Link href="/claims" className="text-[13px] font-medium text-cx-link hover:underline">All claims</Link>
      </PageHeader>

      {c.own && c.status === "draft" ? (
        <Section title="Draft">
          <ClaimForm types={types} today={todayIST()} claimId={c.id} purpose={c.purpose}
            lines={c.lines.map((l) => ({ type_id: l.type_id, spent_on: l.spent_on, description: l.description, amount: l.amount, receipt_key: l.receipt_key, receipt_type: l.receipt_type }))} />
          <ActionForm action={cancelClaim} className="mt-3"><input type="hidden" name="id" value={c.id} /><Submit className={btnDanger} pending="Cancelling">Cancel this claim</Submit></ActionForm>
        </Section>
      ) : (
        <Section flush title="Claim" right={<Status tone={claimTone(c.status)}>{CLAIM_STATUS[c.status] ?? c.status}{c.pay_state ? `, ${PAY_STATE[c.pay_state] ?? c.pay_state}` : ""}</Status>}>
          <b className="block px-4 pb-3 text-[23px] font-bold leading-8 tracking-[-0.02em] tabular-nums">₹{inr(c.total)}</b>
          <Table head={[{ label: "Date" }, { label: "Kind" }, { label: "Description" }, { label: "Amount", right: true }, { label: "Receipt" }]}>
            {c.lines.map((l) => (
              <tr key={l.id}>
                <td className={td}>{fmtDate(l.spent_on)}</td><td className={td}>{l.type}</td><td className={td}>{l.description}</td>
                <td className={`${td} text-right tabular-nums`}>{inr(l.amount)}</td>
                <td className={td}>{l.has_receipt ? <a href={`/claims/receipt/${l.id}`} target="_blank" rel="noreferrer" className={linkCls}>Open</a> : <span className="text-cx-faint">None</span>}</td>
              </tr>
            ))}
          </Table>
          <div className="space-y-1 border-t border-cx-line px-5 py-3 text-[13px] text-cx-text-2">
            {c.queued_month && <p>Paid with the salary of {monthLabel(c.queued_month)}.</p>}
            {c.l1_note && <p>Approver: {c.l1_note}</p>}
            {c.l2_note && <p>HR: {c.l2_note}</p>}
            {c.reject_note && <p className="text-cx-bad">Declined: {c.reject_note}</p>}
          </div>
        </Section>
      )}

      {c.can_decide && (
        <Section title={c.status === "review" ? "Second approval (HR)" : "Your decision"}>
          <ActionForm action={decideClaim} className="space-y-3">
            <input type="hidden" name="id" value={c.id} />
            <div><label htmlFor="note" className={labelCls}>Note (needed to decline)</label><input id="note" name="note" required maxLength={500} className={inputCls} /></div>
            <div className="flex gap-2">
              <button name="approve" value="1" formNoValidate className={btnPrimary}>Approve</button>
              <button name="approve" value="0" className={btnDanger}>Decline</button>
            </div>
          </ActionForm>
        </Section>
      )}
      {c.own && (c.status === "submitted" || c.status === "review") && (
        <ActionForm action={cancelClaim}><input type="hidden" name="id" value={c.id} /><Submit className={btnGhost} pending="Cancelling">Withdraw this claim</Submit></ActionForm>
      )}
      {canPick && c.status === "queued" && c.pay_state === "waiting" && (
        <ActionForm action={unqueueClaim}><input type="hidden" name="id" value={c.id} /><Submit className={btnGhost} pending="Working">Take out of this salary</Submit></ActionForm>
      )}
    </div>
  );
}
