import { guardTab } from "@/lib/access";
import { getSession } from "@/lib/session";
import { sendToOps } from "@/lib/ops-redirect";
import { strParam } from "@/lib/utils";
import { getDepartments, getIsStaff, getItems, getLevels, getMyIssues, getMyRequests } from "@/lib/data/purchase";
import { MyRequestsView, NoRequest } from "@/components/purchase/views";

type SP = Promise<Record<string, string | string[] | undefined>>;
const BASE = "/dashboard/purchase";

// My purchase requests (0850): any staff member raises a request for their department and follows it here. Approval, quotations,
// orders and the store are in Eternity Operations (office and store staff are sent there), vendor bills in Eternity Finance.
export default async function PurchasePage({ searchParams }: { searchParams: SP }) {
  const denied = await guardTab(BASE);
  if (denied) return denied;
  const [session, sp] = await Promise.all([getSession(), searchParams]);
  if (!session) return null;
  sendToOps(session, "inventory", "/inventory/requests");
  if (!session.staffId || !(await getIsStaff())) return <NoRequest title="For staff only." />;
  const [requests, departments, items, issues, lv] = await Promise.all([getMyRequests(session.staffId), getDepartments(), getItems(), getMyIssues(session.staffId), getLevels()]);
  return <MyRequestsView requests={requests} status={strParam(sp.status) ?? ""} departments={departments} items={items} issues={issues} titles={lv.titles} waiting={lv.queue} />;
}
