"use client";
// Fees for a student and their parent: what is due and the button to pay it first, then every bill, every payment with its
// receipt, and (colleges and universities) the letters the office writes about fees.
import { useState } from "react";
import { PageHeader } from "@/components/ui/page-header";
import { Button } from "@/components/ui/button";
import { Field, Input, Select, Textarea } from "@/components/ui/field";
import { BarList, Filter, FilterBar } from "@/ui/parts";
import { Bar, Choices, FactsTable, Icon, Insight, InsightRow, SidePanel, StateButton } from "@/ui/kit";
import { downloadPdf } from "@/lib/pdf";
import { startOnlinePayment } from "@/app/dashboard/fees/pay/actions";
import { requestFeeLetter } from "@/app/dashboard/fees/actions";
import { financialYears, tuitionCertificate } from "@/components/fees/fees-downloads";
import { KIND_LABEL, MODE_LABEL, PURPOSE_LABEL, feeLetterPdf, receiptPdf, type FeeLetterPurpose, type FeeLetterRequest, type InvoiceView, type PaymentView, type ReceiptData } from "@/components/fees/shared";
import { day, Line, money, Notice, Records, State, useAct } from "./records";
import { ProofForm, PROOF_METHOD, type FeeProof, type Part } from "./fee-proof";
import { proofFileLink, withdrawProof } from "@/app/dashboard/fees/proof-actions";

export type FamilyPayment = Pick<PaymentView, "id" | "invoiceId" | "invoiceTitle" | "receiptNo" | "groupNo" | "paidOn" | "amount" | "mode" | "reference" | "note" | "isRefund" | "kind" | "status" | "chequeStatus"> & { receipt: ReceiptData };

export function StudentFees({ parent, student, family, bills, payments, letters, online, frozen, proofs, schedules }: {
  parent: boolean; student: { id: number; name: string }; /** a parent with several children */ family: { id: number; name: string }[]; bills: InvoiceView[]; payments: FamilyPayment[];
  /** colleges and universities; null in schools */ letters: FeeLetterRequest[] | null; online: { test: boolean } | null; frozen: boolean;
  /** proof of payments made outside the app */ proofs: { can: boolean; rows: FeeProof[] };
  /** a due paid in this student's own parts, by bill */ schedules: Record<string, Part[]>;
}) {
  const act = useAct();
  const [open, setOpen] = useState<string | null>(null);
  const years = financialYears();
  const [fy, setFy] = useState(years[0]);
  const [purpose, setPurpose] = useState<FeeLetterPurpose>("education_loan");
  const [to, setTo] = useState("");
  const [note, setNote] = useState("");
  const show = (k: string | null) => { if (act.pending) return; act.setProblem(null); setOpen(k); };

  const unpaid = bills.filter((b) => b.balance > 0).sort((a, b) => a.dueDate.localeCompare(b.dueDate));
  const rows = [...unpaid, ...bills.filter((b) => b.balance <= 0).sort((a, b) => b.dueDate.localeCompare(a.dueDate))];
  const due = unpaid.reduce((n, b) => n + b.balance, 0), late = unpaid.filter((b) => b.overdue).reduce((n, b) => n + b.balance, 0);
  const billed = bills.reduce((n, b) => n + b.amount, 0), paid = bills.reduce((n, b) => n + b.paid, 0);
  const next = unpaid[0];
  // what a fee is made of: the bill to pay now, else the newest one
  const newest = [...bills].sort((a, b) => b.dueDate.localeCompare(a.dueDate));
  const parts = [next, ...newest].find((b) => b && b.lines.filter((l) => l.amount > 0).length > 1);

  const billState = (b: InvoiceView, full?: boolean) => b.status === "paid" ? <State kind="ok" word="Paid" full={full} /> : b.overdue ? <State kind="act" word={b.status === "part" ? "Part paid, late" : "Late"} /> : <State kind="word" word={b.status === "part" ? "Part paid" : "To pay"} />;
  const payState = (p: FamilyPayment, full?: boolean) => p.status !== "valid" ? <State kind="no" word={p.status === "bounced" ? "Bounced" : "Cancelled"} full /> : p.kind !== "payment" ? <State kind="word" word={KIND_LABEL[p.kind]} />
    : p.chequeStatus === "received" ? <State kind="word" word="Not cleared yet" /> : <State kind="ok" word={p.chequeStatus === "cleared" ? "Cleared" : "Received"} full={full} />;
  const signed = (p: FamilyPayment) => (p.isRefund ? `-${money(p.amount)}` : money(p.amount));
  const letterState = (l: FeeLetterRequest, full?: boolean) => l.status === "issued" ? <State kind="ok" word="Ready" full={full} /> : l.status === "pending" ? <State kind="word" word="With the office" /> : <State kind="no" word="Not issued" full={full} />;

  const pay = (b: InvoiceView) => act.make(async () => { const r = await startOnlinePayment(b.id); if (!r.ok) return r.error; window.location.assign(r.url); });
  const getReceipt = (p: FamilyPayment) => act.make(() => downloadPdf(receiptPdf(p.receipt)));
  const getLetter = (l: FeeLetterRequest) => act.make(async () => {
    if (!l.content || !l.letterNo) return "The letter is not ready yet.";
    await downloadPdf(feeLetterPdf({ letterNo: l.letterNo, issuedOn: (l.decidedAt ?? l.createdAt).slice(0, 10), purpose: l.purpose, addressedTo: l.addressedTo, content: l.content }));
  });
  const payButton = (b: InvoiceView) => online && b.balance > 0 ? <Button size="sm" variant="subtle" disabled={act.pending} onClick={() => pay(b)}>Pay {money(b.balance)}</Button> : null;
  const receiptButton = (p: FamilyPayment) => <Button size="sm" variant="subtle" disabled={act.pending} aria-label={`Download receipt ${p.receiptNo}`} onClick={() => getReceipt(p)}><Icon name="download-simple" size={16} />Receipt</Button>;
  // dues that a proof can be sent for: something left to pay and no proof already waiting on it
  const held = new Set(proofs.rows.filter((p) => p.status === "waiting").flatMap((p) => p.bills));
  const provable = unpaid.filter((b) => !held.has(b.id));
  const proofState = (p: FeeProof, full?: boolean) => p.status === "approved" ? <State kind="ok" word="Approved" full={full} /> : p.status === "refused" ? <State kind="no" word="Refused" full /> : <State kind="word" word="Waiting" />;
  const openProof = (p: FeeProof) => act.make(async () => { const r = await proofFileLink(p.id); if (!r.ok) return r.error; window.location.assign(r.url); });
  const problem = act.problem && <p role="alert" className="kc-warn mt-5"><Icon name="warning-circle" size={18} />{act.problem}</p>;
  const state = act.pending ? "working" as const : act.problem ? "failed" as const : "ready" as const;

  const panel = (() => {
    if (!open) return null;
    const id = Number(open.slice(1));
    if (open === "proof") return {
      title: "Upload payment proof",
      body: <ProofForm studentId={student.id} dues={provable} act={act} onSent={() => setOpen(null)} />,
    };
    if (open[0] === "q") {
      const p = proofs.rows.find((x) => x.id === id);
      if (!p) return null;
      const receipt = p.receipt_no ? payments.find((x) => x.groupNo === p.receipt_no || x.receiptNo === p.receipt_no) : undefined;
      return {
        title: "Payment proof",
        body: (
          <>
            <FactsTable facts={[["For", p.titles.join(", ")], ["Amount", <b key="a">{money(p.amount)}</b>], ["Paid on", day(p.paid_on)], ["Mode", PROOF_METHOD[p.method]], ["Reference", p.reference], ["Sent on", day(p.submitted_at)], ["Status", proofState(p, true)], ["Why refused", p.reason], ["Receipt", p.receipt_no]]} />
            <div className="mt-5 flex flex-wrap gap-2">
              <Button size="sm" variant="subtle" disabled={act.pending} onClick={() => openProof(p)}>View proof</Button>
              {receipt && receiptButton(receipt)}
              {p.status === "waiting" && <Button size="sm" variant="subtle" disabled={act.pending} onClick={() => act.run(() => withdrawProof(p.id), () => setOpen(null), "Taken back.")}>Take back</Button>}
            </div>
            {problem}
          </>
        ),
      };
    }
    if (open === "certificate") return {
      title: "Fee certificate",
      body: <><p className="mb-5">The fees paid in a financial year, for income tax.</p><Choices label="Financial year" options={years.map((y) => ({ value: String(y), label: `April ${y} to March ${y + 1}` }))} value={String(fy)} onChange={([v]) => setFy(Number(v))} />{problem}</>,
      foot: <StateButton state={state} ready="Download certificate" working="Making the PDF" done="Downloaded" onClick={() => act.make(async () => (await tuitionCertificate(student.id, fy)) ?? undefined)} />,
    };
    if (open === "ask") return {
      title: "Ask for a fee letter",
      body: (
        <div className="space-y-5">
          <Field label="What is it for" htmlFor="fl-for"><Select id="fl-for" required value={purpose} onChange={(e) => setPurpose(e.target.value as FeeLetterPurpose)}>{(Object.keys(PURPOSE_LABEL) as FeeLetterPurpose[]).map((k) => <option key={k} value={k}>{PURPOSE_LABEL[k]}</option>)}</Select></Field>
          <Field label={purpose === "education_loan" ? "Bank or loan company, with the branch" : "Addressed to"} htmlFor="fl-to"><Input id="fl-to" required={purpose === "education_loan"} maxLength={120} value={to} onChange={(e) => setTo(e.target.value)} /></Field>
          <Field label="Anything the office should know" htmlFor="fl-note"><Textarea id="fl-note" rows={2} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} /></Field>
          {problem}
        </div>
      ),
      foot: <StateButton state={state} ready="Send request" working="Sending" done="Sent" disabled={purpose === "education_loan" && !to.trim()} onClick={() => act.run(() => requestFeeLetter({ studentId: student.id, purpose, addressedTo: to, note }), () => { setTo(""); setNote(""); setOpen(null); }, "Sent. The letter comes here when the office has written it.")} />,
    };
    if (open[0] === "b") {
      const b = bills.find((x) => x.id === id);
      if (!b) return null;
      const got = payments.filter((p) => p.invoiceId === b.id);
      return {
        title: b.title,
        body: (
          <>
            <FactsTable facts={[...b.lines.map((l): [string, React.ReactNode] => [l.name, l.amount < 0 ? `-${money(-l.amount)}` : money(l.amount)]), ["Total", <b key="t">{money(b.amount)}</b>], ["Paid", money(b.paid)], ["Still to pay", b.balance > 0 && <b key="s">{money(b.balance)}</b>], ["Due by", day(b.dueDate)], ["Status", billState(b, true)]]} />
            {schedules[b.id] && <><h3 className="mb-3 mt-8 text-[16px] font-semibold">Your instalment dates</h3><FactsTable facts={schedules[b.id].map((x) => [day(x.date), <span key={x.date}>{money(x.amount)} {x.paid >= x.amount ? <State kind="ok" word="Paid" full /> : x.paid > 0 ? <State kind="word" word={`${money(x.paid)} paid`} /> : null}</span>])} /></>}
            {got.length > 0 && <><h3 className="mb-3 mt-8 text-[16px] font-semibold">Payments</h3><FactsTable facts={got.map((p) => [`${day(p.paidOn)}, ${signed(p)}`, receiptButton(p)])} /></>}
            {problem}
          </>
        ),
        foot: online && b.balance > 0 ? <StateButton state={state} ready={`Pay ${money(b.balance)}`} working="Opening" done="Opened" onClick={() => pay(b)} /> : undefined,
      };
    }
    if (open[0] === "p") {
      const p = payments.find((x) => x.id === id);
      return p ? {
        title: `Receipt ${p.receiptNo}`,
        body: <><FactsTable facts={[["For", p.invoiceTitle], ["Amount", <b key="a">{signed(p)}</b>], ["Paid on", day(p.paidOn)], ["Mode", MODE_LABEL[p.mode] ?? p.mode], ["Status", payState(p, true)], ["Reference", p.reference], ["Part of receipt", p.groupNo]]} />{problem}</>,
        foot: <StateButton state={state} ready="Download receipt" working="Making the PDF" done="Downloaded" onClick={() => getReceipt(p)} />,
      } : null;
    }
    const l = letters?.find((x) => x.id === id);
    return l ? {
      title: PURPOSE_LABEL[l.purpose],
      body: <><FactsTable facts={[["Addressed to", l.addressedTo], ["Asked on", day(l.createdAt)], ["Status", letterState(l, true)], ["Letter number", l.letterNo], ["Note sent", l.note], ["From the office", l.officeNote]]} />{problem}</>,
      foot: l.status === "issued" && l.content && l.letterNo ? <StateButton state={state} ready="Download letter" working="Making the PDF" done="Downloaded" onClick={() => getLetter(l)} /> : undefined,
    } : null;
  })();

  const waiting = letters?.some((l) => l.status === "pending");
  return (
    <div>
      <PageHeader title="Fees" actions={<>
        {proofs.can && !frozen && provable.length > 0 && <Button variant="subtle" aria-expanded={open === "proof"} onClick={() => show("proof")}>Upload payment proof</Button>}
        <Button variant="subtle" aria-expanded={open === "certificate"} onClick={() => show("certificate")}>Fee certificate</Button>
        {online && next && <Button disabled={act.pending} onClick={() => pay(next)}>Pay {money(next.balance)}</Button>}
      </>} />
      {family.length > 1 && <FilterBar label="Child"><Filter label="Student" items={family.map((k) => ({ href: `/dashboard/fees?child=${k.id}`, label: k.name, active: k.id === student.id }))} /></FilterBar>}
      {frozen && <Line bad>Fees are moving to a new system this morning. Payments open again in a few hours.</Line>}
      {!open && act.problem && <Line bad>{act.problem}</Line>}
      {bills.length > 0 && (
        <InsightRow>
          <Insight title="Due now" figure={money(due)} bad={late > 0}>
            {next ? <><p>{next.title}, by {day(next.dueDate)}</p>{late > 0 && late < due && <p className="mt-1 text-down"><b>{money(late)}</b> late</p>}<p className="mt-1">{online ? online.test ? "Test payments only, no real money" : "Pay online or at the office" : "Pay at the office or by bank transfer"}</p></> : <State kind="ok" word="Nothing to pay" full />}
          </Insight>
          <Insight title="Paid" figure={money(paid)} word={`/${money(billed)}`}><Bar pct={billed > 0 ? (paid / billed) * 100 : 0} label={`${money(paid)} paid of ${money(billed)}`} /></Insight>
          {parts && <Insight title={`What ${parts.title} covers`}><div className="[&_.ct-bl-row]:min-h-5!"><BarList label={`What ${parts.title} covers`} limit={5} items={[...parts.lines].filter((l) => l.amount > 0).sort((a, b) => b.amount - a.amount).map((l, i) => ({ key: `${i}`, label: l.name, value: l.amount, text: money(l.amount) }))} /></div></Insight>}
        </InsightRow>
      )}
      <Records title="Bills" named={payments.length > 0 || !!letters} rows={rows} rowKey={(b) => `b${b.id}`} name={(b) => b.title} open={open} onOpen={show} none={`No bills yet. They come here when the office raises them${parent ? "" : " for you"}.`}
        filters={unpaid.length > 0 && rows.length > 6 ? [{ key: "s", label: "Status", all: "All bills", options: [{ value: "open", label: "To pay" }, { value: "paid", label: "Paid" }], test: (b, v) => (b.balance > 0) === (v === "open") }] : []}
        cols={[
          { head: "Bill", cell: (b) => b.title, lead: true },
          { head: "Due by", cell: (b) => day(b.dueDate), width: "17%" },
          { head: "Amount", cell: (b) => money(b.amount), align: "r", width: "12%" },
          { head: "Paid", cell: (b) => money(b.paid), align: "r", width: "12%" },
          { head: "Still to pay", cell: (b) => (b.balance > 0 ? <b>{money(b.balance)}</b> : money(0)), align: "r", width: "12%" },
          { head: "Status", cell: (b) => billState(b), align: "c", width: "13%" },
        ]}
        phone={(b) => ({ title: b.title, line: b.balance > 0 && b.paid > 0 ? `${money(b.paid)} paid of ${money(b.amount)}` : null, act: "View",
          chips: [b.balance > 0 ? { text: `${money(b.balance)} to pay`, tone: "bad" } : { text: `${money(b.amount)} paid`, tone: "good" }, { text: `By ${day(b.dueDate)}` }, b.overdue && { text: "Late", tone: "bad" }] })}
        act={online && unpaid.length > 1 ? { head: "Pay online", cell: payButton, width: "15%" } : undefined} />
      {payments.length > 0 && (
        <Records title="Payments and receipts" named rows={payments} rowKey={(p) => `p${p.id}`} name={(p) => `receipt ${p.receiptNo}`} none="" page={8} open={open} onOpen={show}
          phone={(p) => ({ title: p.invoiceTitle, line: <>{p.receiptNo}{(p.status !== "valid" || p.kind !== "payment" || p.chequeStatus === "received") && <span className="mt-1 block">{payState(p, true)}</span>}</>, act: "View", chips: [{ text: signed(p) }, { text: day(p.paidOn) }, { text: MODE_LABEL[p.mode] ?? p.mode }] })}
          cols={[
            { head: "Paid on", cell: (p) => day(p.paidOn), width: "17%" },
            { head: "For", cell: (p) => p.invoiceTitle, lead: true },
            { head: "Receipt number", cell: (p) => p.receiptNo, width: "17%" },
            { head: "Mode", cell: (p) => MODE_LABEL[p.mode] ?? p.mode, width: "12%" },
            { head: "Amount", cell: signed, align: "r", width: "12%" },
            { head: "Status", cell: (p) => payState(p), align: "c", width: "12%" },
          ]}
          act={{ head: "Download", cell: receiptButton, width: "12%" }} />
      )}
      {proofs.rows.length > 0 && (
        <Records title="Payment proofs" named rows={proofs.rows} rowKey={(p) => `q${p.id}`} name={(p) => `payment proof ${p.reference}`} none="" page={8} open={open} onOpen={show}
          phone={(p) => ({ title: p.titles.join(", "), line: proofState(p, true), act: "View", chips: [{ text: money(p.amount) }, { text: day(p.paid_on) }, { text: p.reference }] })}
          cols={[
            { head: "Paid on", cell: (p) => day(p.paid_on), width: "17%" },
            { head: "For", cell: (p) => p.titles.join(", "), lead: true },
            { head: "Reference", cell: (p) => p.reference, width: "18%" },
            { head: "Amount", cell: (p) => money(p.amount), align: "r", width: "12%" },
            { head: "Status", cell: (p) => proofState(p), align: "c", width: "14%" },
          ]} />
      )}
      {letters && (
        <Records title="Fee letters" named rows={letters} rowKey={(l) => `l${l.id}`} name={(l) => PURPOSE_LABEL[l.purpose]} open={open} onOpen={show} none="No fee letters yet."
          phone={(l) => ({ title: PURPOSE_LABEL[l.purpose], line: letterState(l, true), act: "View", chips: [!!l.addressedTo && { text: l.addressedTo }, { text: day(l.createdAt) }] })}
          right={!waiting && <Button size="sm" variant="subtle" aria-expanded={open === "ask"} onClick={() => show("ask")}>Ask for a fee letter</Button>}
          cols={[
            { head: "For", cell: (l) => PURPOSE_LABEL[l.purpose], lead: true },
            { head: "Addressed to", cell: (l) => l.addressedTo, width: "32%" },
            { head: "Asked on", cell: (l) => day(l.createdAt), width: "18%" },
            { head: "Status", cell: (l) => letterState(l), align: "c", width: "18%" },
          ]} />
      )}
      <SidePanel open={!!panel} title={panel?.title ?? ""} onClose={() => show(null)} foot={panel && "foot" in panel ? panel.foot : undefined}>{panel?.body}</SidePanel>
      <Notice said={act.said?.ok ? act.said : null} onClose={act.hush} />
    </div>
  );
}
