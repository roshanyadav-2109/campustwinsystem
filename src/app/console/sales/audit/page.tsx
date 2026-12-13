import { redirect } from "next/navigation";
import { can, getConsoleUser } from "@/lib/support";
import * as S from "@/lib/sales";
import { ZoneHeader, ConsoleTable } from "@/components/console/table";

export default async function AuditPage() {
  const u = await getConsoleUser();
  if (!u || !can(u, "sales.audit")) redirect("/console/sales");
  const r = await S.auditList(u.email);
  return (
    <div>
      <ZoneHeader title="Audit log" sub="Every rate card, lead, fee, price, discount and approval change. The latest 300." />
      <ConsoleTable rows={r.rows ?? []} rowKey={(a) => a.id}
        columns={[
          { key: "a", label: "When", render: (a) => new Date(a.at).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }) },
          { key: "b", label: "Who", render: (a) => a.by },
          { key: "c", label: "What", render: (a) => `${a.area}: ${a.action}` },
          { key: "d", label: "Ref", render: (a) => a.ref ?? "" },
          { key: "e", label: "Detail", render: (a) => <span className="line-clamp-2 max-w-md break-words text-[12.5px]">{a.detail ? JSON.stringify(a.detail).slice(0, 200) : ""}</span> },
        ]} />
    </div>
  );
}
