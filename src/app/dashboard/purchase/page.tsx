import { guardTab } from "@/lib/access";
import { getSession } from "@/lib/session";
import { numParam, strParam } from "@/lib/utils";
import { Card, Empty, PageHead, Tabs } from "@/ui/parts";
import {
  getAccess, getBills, getItems, getLedger, getLookups, getOrders, getRequests, getRules, getSpend, getStore, getVendors,
} from "@/lib/data/purchase";
import { ApprovalsView, BillsView, OrdersView, ReportsView, RequestsView, StoreView, VendorsView } from "@/components/purchase/views";
import { RulesPanel } from "@/components/purchase/forms";

type SP = Promise<Record<string, string | string[] | undefined>>;
const BASE = "/dashboard/purchase";

// Store and purchase (0850): any staff member raises a purchase request; approvers decide by amount; the store desk (Stores Officer,
// office) takes quotations, orders, receives goods into the inventory, issues stock and tracks vendor bills. The principal,
// finance head and Management read. Accounting is not here: that is Eternity Finance.
export default async function PurchasePage({ searchParams }: { searchParams: SP }) {
  const denied = await guardTab(BASE);
  if (denied) return denied;
  const [session, sp, access] = await Promise.all([getSession(), searchParams, getAccess()]);
  if (!session) return null;
  if (!access.staff) return <div className="mx-auto max-w-[1240px]"><PageHead title="Store and purchase" /><Card><Empty icon="overview" title="For staff only" /></Card></div>;

  const { requests, queue } = await getRequests();
  const keys = ["requests", "approvals", ...(access.reader ? ["orders", "bills", "vendors"] : []), ...(access.desk ? ["store"] : []), ...(access.reader ? ["reports", "rules"] : [])];
  const labels: Record<string, string> = { requests: "Requests", approvals: "Approvals", orders: "Orders", bills: "Vendor bills", vendors: "Vendors", store: "Store", reports: "Reports", rules: "Rules" };
  const asked = strParam(sp.view);
  const view = keys.includes(asked ?? "") ? (asked as string) : queue.length > 0 ? "approvals" : "requests";
  const status = strParam(sp.status) ?? "";

  let body: React.ReactNode = null;
  if (view === "requests") {
    const [lk, items, st] = await Promise.all([getLookups(), getItems(), getStore(false)]);
    body = <RequestsView requests={requests} access={access} status={status} departments={lk.departments} items={items} myStaffId={session.staffId ?? 0} issues={st.issues} />;
  } else if (view === "approvals") {
    body = <ApprovalsView requests={requests} queue={queue} />;
  } else if (view === "orders") {
    body = <OrdersView orders={await getOrders()} requests={requests} status={status} />;
  } else if (view === "bills") {
    body = <BillsView bills={await getBills()} canPay={access.finance} />;
  } else if (view === "vendors") {
    body = <VendorsView vendors={await getVendors()} canEdit={access.desk} />;
  } else if (view === "store") {
    const [lk, st] = await Promise.all([getLookups(), getStore(true)]);
    body = <StoreView items={st.items} issues={st.issues} reorder={st.reorder} canDesk={access.desk} departments={lk.departments} staff={lk.staff} />;
  } else if (view === "reports") {
    const itemId = numParam(sp.item);
    const [spend, orders, items, ledger] = await Promise.all([getSpend(), getOrders(), getItems(), itemId ? getLedger(itemId) : Promise.resolve({ item: null, rows: [] })]);
    body = <ReportsView spend={spend} requests={requests} orders={orders} items={items} itemId={itemId} ledger={ledger} />;
  } else if (view === "rules") {
    const r = await getRules();
    body = <RulesPanel slabs={r.slabs} rules={r.rules} canEdit={access.settings} />;
  }
  return (
    <div className="mx-auto max-w-[1240px]">
      <PageHead title="Store and purchase" />
      <Tabs label="Store and purchase sections" items={keys.map((k) => ({ href: `${BASE}?view=${k}`, label: labels[k], active: k === view, needs: k === "approvals" ? queue.length : 0 }))} />
      {body}
    </div>
  );
}
