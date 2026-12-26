import Link from "next/link";
import { requireSetUp } from "@/lib/context";
import { PageHeader, btnPrimary } from "@/components/ui";
import { Tabs } from "@/components/tabs";

export default async function TasksLayout({ children }: { children: React.ReactNode }) {
  const ctx = await requireSetUp();
  const lead = ctx.isAdmin || ctx.hasAny(["owner", "desk_admin", "team_lead", "viewer"]);
  return (
    <div>
      <PageHeader title="Tasks">
        {ctx.canWork && <Link href="/tasks/new" className={btnPrimary}>New task</Link>}
      </PageHeader>
      <Tabs items={[
        { href: "/tasks", label: "Mine", exact: true },
        { href: "/tasks/made", label: "Given by me" },
        { href: "/tasks/board", label: "Whole team" },
        { href: "/tasks/overdue", label: "Overdue" },
        { href: "/tasks/done", label: "Done" },
        ...(lead ? [{ href: "/tasks/reports", label: "Reports" }] : []),
      ]} />
      {children}
    </div>
  );
}
