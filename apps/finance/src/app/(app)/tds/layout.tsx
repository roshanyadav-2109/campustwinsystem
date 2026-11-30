import { Tabs } from "@/components/tabs";
import { getCtx } from "@/lib/context";

export default async function TdsLayout({ children }: { children: React.ReactNode }) {
  const ctx = await getCtx();
  const head = ctx.hasAny(["owner", "finance_head"]);
  return (
    <div>
      <Tabs items={[
        { href: "/tds", label: "Deductions", exact: true },
        { href: "/tds/deduct", label: "Deduct on a payment" },
        { href: "/tds/challans", label: "Challans" },
        { href: "/tds/return", label: "Quarterly return" },
        { href: "/tds/certificates", label: "Statements for payees" },
        { href: "/tds/receivable", label: "TDS others deducted from us" },
        { href: "/tds/party", label: "PAN of vendors" },
        ...(head ? [{ href: "/tds/settings", label: "TDS settings" }] : []),
      ]} />
      {children}
    </div>
  );
}
