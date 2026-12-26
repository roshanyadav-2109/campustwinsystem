// What needs a second person (maker-checker), in words. Kinds match fin.approval_policy / fin.approval_request.
export const APPROVAL_KINDS: { kind: string; label: string; hint: string; head?: boolean }[] = [
  { kind: "payment", label: "Payments", hint: "Money paid out. By default over Rs 50,000." },
  { kind: "bank_file", label: "Bank payment files", hint: "A file of payments handed to your own bank." },
  { kind: "refund", label: "Refunds and deposit returns", hint: "Always, unless you switch it off." },
  { kind: "concession", label: "Concessions above the limit", hint: "Scholarships and discounts." },
  { kind: "fine_waiver", label: "Fine waivers", hint: "Late fines removed." },
  { kind: "receipt_cancel", label: "Cancelling a receipt", hint: "A cashier asks; an approver decides." },
  { kind: "journal", label: "Journal entries", hint: "Off by default. Switch on with an amount." },
  { kind: "voucher_cancel", label: "Cancelling a posted voucher", hint: "Off by default." },
  { kind: "budget_override", label: "Spending over budget", hint: "Only when a budget is set to ask for approval." },
  { kind: "fee_transfer", label: "Moving a payer to another class or structure", hint: "Cancels and re-bills instalments." },
  { kind: "master_edit", label: "Changes to bank, TDS and GST details", hint: "Off by default." },
  { kind: "period_unlock", label: "Unlocking a closed period", hint: "A Finance Head decides.", head: true },
  { kind: "year_close", label: "Closing the year", hint: "A Finance Head decides.", head: true },
  { kind: "opening_balance", label: "Editing opening balances", hint: "A Finance Head decides.", head: true },
];
export const KIND_NAME: Record<string, string> = Object.fromEntries(APPROVAL_KINDS.map((k) => [k.kind, k.label]));
