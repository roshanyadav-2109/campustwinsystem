import Link from "next/link";
import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { KIND_NAME } from "@/lib/access";
import { amt, fmtDate } from "@/lib/format";
import { PageHeader, Section, Table, td, Empty, Status, inputBase, btnGhost, btnPrimary, btnQuiet } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { decide, decideMany, withdraw } from "./actions";
import { SelectAll } from "@/components/select-all";

export const metadata = { title: "Approvals" };
export const dynamic = "force-dynamic";

type Row = { id: number; kind: string; ref: string; amount: number | null; summary: string | null; checker_role: string; status: string; maker_id: string; reason: string | null; created_at: string; decided_at: string | null };

// Items waiting for a second person (maker-checker), and what was decided lately. Packages that need approval call
// fin.approval_request; this page is where it is decided.
export default async function Approvals() {
  const ctx = await getCtx();
  const db = loose(ctx.db);
  const { data } = await db.from("approval").select("id, kind, ref, amount, summary, checker_role, status, maker_id, reason, created_at, decided_at")
    .eq("org_id", ctx.org.id).order("id", { ascending: false }).limit(100);
  const rows = (data ?? []) as Row[];
  const waiting = rows.filter((r) => r.status === "pending");
  const recent = rows.filter((r) => r.status !== "pending").slice(0, 30);
  const canDecide = (r: Row) => r.maker_id !== ctx.userId && (r.checker_role === "finance_head" ? ctx.isHead || ctx.isOwner : ctx.isApprover || ctx.isHead || ctx.isOwner);
  const mine = waiting.filter(canDecide);

  return (
    <div className="space-y-4">
      <PageHeader title="Approvals" sub="A second person approves each item. Nobody approves their own." />
      <Section title={`Waiting (${waiting.length})`} flush right={mine.length > 1 ? (
        <ActionForm action={decideMany} id="bulk-approve" className="flex flex-wrap items-center gap-3">
          <SelectAll form="bulk-approve" name="pick" />
          <Submit className={btnPrimary} pending="Approving">Approve ticked</Submit>
        </ActionForm>
      ) : undefined}>
        {waiting.length ? (
          <Table head={[{ label: "Request" }, { label: "Amount", right: true }, { label: "Asked" }, { label: "Decision" }]}>
            {waiting.map((r) => (
              <tr key={r.id} className="align-top">
                <td className={td}><span className="flex items-start gap-2.5">{mine.length > 1 && canDecide(r) && <input type="checkbox" name="pick" value={r.id} form="bulk-approve" aria-label={`Tick request ${r.id}`} className="mt-1 h-4 w-4 shrink-0" />}<span><span className="text-cx-text">{KIND_NAME[r.kind] ?? r.kind}</span><span className="block text-[12.5px] text-cx-muted">{r.summary ?? r.ref}</span><span className="block text-[12px] text-cx-faint">{r.ref.startsWith("voucher:") ? <Link href={`/v/${r.ref.slice(8)}`} className="underline">Open the voucher to check it</Link> : r.ref}</span></span></span></td>
                <td className={`${td} text-right tabular-nums`}>{r.amount !== null ? amt(r.amount) : ""}</td>
                <td className={td}>{fmtDate(r.created_at.slice(0, 10))}{r.maker_id === ctx.userId && <span className="block text-[12px] text-cx-muted">By you</span>}</td>
                <td className={td}>
                  {r.maker_id === ctx.userId ? (
                    <ActionForm action={withdraw}><input type="hidden" name="id" value={r.id} /><Submit className={btnQuiet} pending="Withdrawing">Withdraw</Submit></ActionForm>
                  ) : canDecide(r) ? (
                    <ActionForm action={decide} className="flex flex-wrap items-center gap-2">
                      <input type="hidden" name="id" value={r.id} />
                      <label htmlFor={`rs-${r.id}`} className="sr-only">Reason</label>
                      <input id={`rs-${r.id}`} name="reason" required maxLength={300} placeholder="Reason (needed to turn down)" className={`${inputBase} w-52`} />
                      <button name="verdict" value="approve" formNoValidate className={btnPrimary}>Approve</button>
                      <button name="verdict" value="reject" className={btnGhost}>Turn down</button>
                    </ActionForm>
                  ) : <span className="text-[12.5px] text-cx-muted">Waiting for {r.checker_role === "finance_head" ? "a Finance Head" : "an approver"}</span>}
                </td>
              </tr>
            ))}
          </Table>
        ) : <Empty>Nothing is waiting for approval.</Empty>}
      </Section>
      <Section title="Decided recently" flush>
        {recent.length ? (
          <Table head={[{ label: "Request" }, { label: "Amount", right: true }, { label: "Result" }]}>
            {recent.map((r) => (
              <tr key={r.id}>
                <td className={td}><span className="text-cx-text">{KIND_NAME[r.kind] ?? r.kind}</span><span className="block text-[12.5px] text-cx-muted">{r.summary ?? r.ref}</span></td>
                <td className={`${td} text-right tabular-nums`}>{r.amount !== null ? amt(r.amount) : ""}</td>
                <td className={td}><Status tone={r.status === "approved" || r.status === "used" ? "ok" : r.status === "rejected" ? "bad" : "off"}>{r.status === "used" ? "Approved and done" : r.status === "approved" ? "Approved" : r.status === "rejected" ? "Turned down" : "Withdrawn"}</Status>{r.reason && <span className="block text-[12px] text-cx-muted">{r.reason}</span>}</td>
              </tr>
            ))}
          </Table>
        ) : <Empty>Nothing decided yet.</Empty>}
      </Section>
    </div>
  );
}
