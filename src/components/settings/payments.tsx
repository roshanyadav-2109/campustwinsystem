"use client";
// Online payment: the payments (with those that need someone first), the gateways, the details for the public pages, and the lines for
// a gateway's form. Only the finance person has the last three.
import { useState } from "react";
import { Field, Input } from "@/components/ui/field";
import { Facts, Records } from "@/components/student/record-list";
import { Line, money, Notice, State, useAct } from "@/components/student/records";
import { resolvePayment } from "@/app/dashboard/settings/payments/actions";
import { PanelForm, SettingsHead, Views } from "./kit";
import { AddGateway, PaymentGateways, type GatewayRow } from "./payment-gateways";
import { ForTheGateway, PolicyDetails, type PaymentProfile } from "./gateway-application";
import { Face } from "@/ui/parts";

export type OrderRow = { id: number; created_at: string; amount: number; status: string; mode: string; provider: string; failure_reason: string | null;
  refund_due: number; refunded_amount: number; method: string | null; student: { full_name: string; photo_path?: string | null; gender?: string | null } | null; fee_payment: { receipt_no: string } | null };
type Act = ReturnType<typeof useAct>;
const STATUS: Record<string, string> = { created: "Started", pending: "Bank is working on it", paid: "Paid", failed: "Failed", expired: "Not finished", review: "Needs checking" };
const when = (d: string) => new Date(d).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

export function PaymentsPage({ gateways, orders, attention, owner, note, canResolve, profile, site, school }: {
  gateways: GatewayRow[]; orders: OrderRow[]; attention: OrderRow[]; /** this person looks after payment settings */ owner: boolean; note: string | null; canResolve: boolean;
  profile: PaymentProfile | null; site: string; school: { name: string; higherEd: boolean };
}) {
  const act = useAct();
  const payer = school.higherEd ? "students" : "parents";
  const payments = {
    id: "payments", label: "Payments", body: (
      <>
        {attention.length > 0 && <div className="mb-11"><Orders act={act} title="Needs someone" orders={attention} canResolve={canResolve} attention /></div>}
        <Orders act={act} title={attention.length > 0 ? "The last 100 payments" : undefined} orders={orders} canResolve={false} />
      </>
    ),
  };
  const setUp = owner ? [
    { id: "gateways", label: "Gateways", body: <PaymentGateways act={act} gateways={gateways} webhookBase={site} payer={payer} /> },
    { id: "policies", label: "Policy pages", body: <PolicyDetails act={act} profile={profile} school={school.name} /> },
    { id: "form", label: "For the gateway's form", body: <ForTheGateway legalName={profile?.legal_name ?? ""} site={site} school={school} /> },
  ] : [];
  return (
    <div>
      <SettingsHead title="Online payment" actions={owner && <AddGateway act={act} first={!gateways.length} />} />
      {note && <Line>{note}</Line>}
      <Views label="Online payment" items={gateways.some((g) => g.active) || !owner ? [payments, ...setUp] : [...setUp, payments]} />
      <Notice said={act.said} onClose={act.hush} />
    </div>
  );
}

function Orders({ act, title, orders, canResolve, attention }: { act: Act; title?: string; orders: OrderRow[]; canResolve: boolean; attention?: boolean }) {
  const status = (o: OrderRow, full?: boolean) => { const word = STATUS[o.status] ?? o.status; return o.status === "paid" ? <State kind="ok" word={word} full={full} /> : <State kind={o.status === "review" ? "act" : "word"} word={word} />; };
  const due = (o: OrderRow) => Number(o.refund_due) > 0;
  return (
    <Records label={title ?? "Online payments"} title={title} none="No online payments yet." search={attention ? undefined : "Student or receipt"} onOpen={() => act.setProblem(null)}
      filters={attention ? [] : [{ key: "status", label: "Status", options: [{ value: "", label: "All" }, ...Object.entries(STATUS).map(([value, label]) => ({ value, label }))] }]}
      columns={[{ label: "Student", width: "24%" }, { label: "When" }, { label: "Amount", align: "right" }, ...(attention ? [{ label: "What is wrong" }] : [{ label: "Status" }, { label: "Receipt", wide: true }, { label: "Gateway", wide: true }])]}
      rows={orders.map((o) => ({
        id: o.id, name: o.student?.full_name ?? "Payment", find: o.fee_payment?.receipt_no ?? "", tags: { status: o.status },
        cells: [o.student ? <span key="p" className="flex items-center gap-3"><Face name={o.student.full_name} photo={o.student.photo_path} gender={o.student.gender} size={28} />{o.student.full_name}</span> : null, when(o.created_at), money(Number(o.amount)), ...(attention ? [<State key="w" kind="act" word={due(o) ? `Give back ${money(Number(o.refund_due))}` : o.failure_reason ?? "Check this payment"} />] : [status(o), o.fee_payment?.receipt_no, `${o.provider}${o.mode === "test" ? ", test" : ""}`])],
        body: (
          <div className="space-y-7">
            <Facts facts={[["When", when(o.created_at)], ["Amount", money(Number(o.amount))], ["Status", status(o, true)], ["Reason", o.failure_reason], ["To give back", due(o) && money(Number(o.refund_due))], ["Given back", Number(o.refunded_amount) > 0 && money(Number(o.refunded_amount))],
              ["Receipt", o.fee_payment?.receipt_no], ["Gateway", `${o.provider}${o.mode === "test" ? ", test only" : ""}`], ["Paid by", o.method]]} />
            {canResolve && <Resolve act={act} id={o.id} />}
          </div>
        ),
      }))} />
  );
}

// The office notes what it did about a payment that needed checking.
function Resolve({ act, id }: { act: Act; id: number }) {
  const [note, setNote] = useState("");
  return (
    <PanelForm act={act} save="Mark as settled" ready={!!note.trim()} onSave={() => act.run(() => resolvePayment(id, note), undefined, "Marked as settled")}>
      <Field label="What was done" htmlFor="pay-note"><Input id="pay-note" required placeholder="Refunded by bank transfer on 2 Dec" value={note} onChange={(e) => setNote(e.target.value)} /></Field>
    </PanelForm>
  );
}
