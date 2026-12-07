import { bankCtx } from "@/lib/bank/ctx";
import { BankTabs } from "@/components/bank-tabs";

export default async function BankLayout({ children }: { children: React.ReactNode }) {
  const ctx = await bankCtx("link");
  const viewer = ctx.hasAny(["owner", "finance_head", "accountant", "approver", "auditor"]);
  const tabs: [string, string][] = [];
  if (viewer && ctx.books) {   // 0864: Finance Basic has payment links only
    tabs.push(["/bank", "Accounts"]);
    if (ctx.manage) tabs.push(["/bank/import", "Import statement"]);
    tabs.push(["/bank/match", "Match"]);
    if (ctx.manage) tabs.push(["/bank/rules", "Rules"]);
    tabs.push(["/bank/reconcile", "Reconciliation"], ["/bank/payments", "Payment files"], ["/bank/cheques", "Cheques"]);
    if (ctx.manage) tabs.push(["/bank/vendors", "Vendor bank details"]);
  }
  tabs.push(["/bank/links", "Payment links"]);
  return <div><BankTabs tabs={tabs} />{children}</div>;
}
