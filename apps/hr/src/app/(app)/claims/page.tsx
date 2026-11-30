import Link from "next/link";
import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { fmtDate, todayIST } from "@/lib/format";
import { inr, monthLabel } from "@/lib/payroll";
import { CLAIM_STATUS, PAY_STATE, claimTone, type ClaimRow, type ClaimType } from "@/lib/flow";
import { PageHeader, Section, Empty, Status, Table, td, inputBase, btnPrimary, linkCls } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { queueClaims } from "./actions";
import { ClaimForm } from "./claim-form";

export const metadata = { title: "Claims" };
export const dynamic = "force-dynamic";

function ClaimTable({ rows, who }: { rows: ClaimRow[]; who: boolean }) {
  return (
    <Table head={[...(who ? [{ label: "Person" }] : []), { label: "Claim" }, { label: "Total", right: true }, { label: "Status" }]}>
      {rows.map((c) => (
        <tr key={c.id}>
          {who && <td className={td}>{c.employee}</td>}
          <td className={td}><Link href={`/claims/${c.id}`} className={linkCls}>{c.purpose}</Link><p className="text-[12px] text-cx-faint">#{c.id} · {fmtDate(c.created_at.slice(0, 10))}</p></td>
          <td className={`${td} text-right tabular-nums`}>{inr(c.total)}</td>
          <td className={td}><Status tone={claimTone(c.status)}>{CLAIM_STATUS[c.status] ?? c.status}{c.pay_state ? ` · ${PAY_STATE[c.pay_state] ?? c.pay_state}` : ""}</Status></td>
        </tr>
      ))}
    </Table>
  );
}

export default async function Claims() {
  const ctx = await getCtx();
  const db = loose(ctx.db);
  const org = ctx.org.id;
  const canPick = ctx.roles.includes("payroll") || ctx.roles.includes("hr_head");
  const canSetup = canPick || ctx.roles.includes("hr_exec");
  const [mine, inbox, all, types] = await Promise.all([
    ctx.employeeId ? db.rpc("claims_list", { p_org: org, p_scope: "mine" }) : Promise.resolve({ data: [] }),
    db.rpc("claims_list", { p_org: org, p_scope: "inbox" }),
    canPick ? db.rpc("claims_list", { p_org: org, p_scope: "all" }) : Promise.resolve({ data: [] }),
    db.rpc("claim_types", { p_org: org }),
  ]);
  const myRows = (mine.data ?? []) as ClaimRow[];
  const inboxRows = (inbox.data ?? []) as ClaimRow[];
  const pick = ((all.data ?? []) as ClaimRow[]).filter((c) => c.status === "approved");
  const inPayroll = ((all.data ?? []) as ClaimRow[]).filter((c) => c.status === "queued");
  const claimTypes = ((types.data ?? []) as ClaimType[]);
  const today = todayIST();

  return (
    <div className="max-w-[1000px] space-y-5">
      <PageHeader title="Claims" sub="Expense claims with receipts, approved by your approver and paid with salary">
        {canSetup && <Link href="/claims/setup" className="text-[13px] font-medium text-cx-link hover:underline">Claim types and settings</Link>}
      </PageHeader>

      {inboxRows.length > 0 && (
        <Section title="Waiting for your approval" flush><ClaimTable rows={inboxRows} who /></Section>
      )}

      {canPick && (
        <Section title="Approved: add to payroll" desc="Each claim becomes a one-time payment in the month you choose, paid when that month's run is approved." flush>
          {pick.length ? (
            <ActionForm action={queueClaims}>
              <Table head={[{ label: "" }, { label: "Person" }, { label: "Claim" }, { label: "Total", right: true }]}>
                {pick.map((c) => (
                  <tr key={c.id}>
                    <td className={td}><input type="checkbox" name="id" value={c.id} aria-label={`Add claim ${c.id}`} /></td>
                    <td className={td}>{c.employee}</td>
                    <td className={td}><Link href={`/claims/${c.id}`} className={linkCls}>{c.purpose}</Link></td>
                    <td className={`${td} text-right tabular-nums`}>{inr(c.total)}</td>
                  </tr>
                ))}
              </Table>
              <div className="flex flex-wrap items-center gap-2 border-t border-cx-line px-5 py-3">
                <label htmlFor="q-month" className="text-[13px] text-cx-text-2">Pay in</label>
                <input id="q-month" name="month" type="month" defaultValue={today.slice(0, 7)} max={today.slice(0, 7)} className={inputBase} />
                <Submit className={btnPrimary} pending="Adding">Add ticked claims to payroll</Submit>
              </div>
            </ActionForm>
          ) : <Empty>No approved claims are waiting for payroll.</Empty>}
        </Section>
      )}
      {canPick && inPayroll.length > 0 && (
        <Section title="In payroll" flush><ClaimTable rows={inPayroll} who /></Section>
      )}

      {ctx.employeeId && (
        <>
          <Section title="My claims" flush>{myRows.length ? <ClaimTable rows={myRows} who={false} /> : <Empty>You have not made any claims yet.</Empty>}</Section>
          <Section title="New claim" desc="Attach a receipt to each expense. You can save a draft and finish later.">
            {claimTypes.some((t) => t.active)
              ? <ClaimForm types={claimTypes} today={today} claimId={null} />
              : <p className="text-[13.5px] text-cx-muted">HR has not set up any claim types yet.{canSetup ? " Add them under Claim types and settings." : ""}</p>}
          </Section>
        </>
      )}
      {!ctx.employeeId && !canPick && inboxRows.length === 0 && <Section><Empty>Nothing here for you.</Empty></Section>}
      <p className="text-[12px] text-cx-faint">Months shown as {monthLabel(today.slice(0, 7) + "-01")}.</p>
    </div>
  );
}
