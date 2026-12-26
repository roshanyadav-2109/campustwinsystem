import Link from "next/link";
import { requireSetUp } from "@/lib/context";
import { PageHeader, btnPrimary } from "@/components/ui";
import { Tabs } from "@/components/tabs";
import { FilesFrame } from "./frame";
import { SETTINGS_TITLES } from "@/lib/nav";

// Files shell: one heading, the boxes as tabs. Which tabs show follows the person's role (the database still decides what each holds).
export default async function FilesLayout({ children }: { children: React.ReactNode }) {
  const ctx = await requireSetUp();
  const lead = ctx.isAdmin || ctx.hasAny(["owner", "desk_admin", "team_lead", "viewer"]);
  return (
    <FilesFrame page={children} titles={SETTINGS_TITLES}>
      <PageHeader title="Files">
        {ctx.canWork && <Link href="/files/new" className={btnPrimary}>New file</Link>}
      </PageHeader>
      <Tabs items={[
        { href: "/files", label: "With me", exact: true },
        { href: "/files/list/sent", label: "Sent" },
        { href: "/files/list/open", label: "All open" },
        { href: "/files/list/overdue", label: "Overdue" },
        { href: "/files/list/closed", label: "Closed" },
      ]} more={[[
        { href: "/files/list/pending", label: "Waiting on me" },
        { href: "/files/list/archived", label: "Archived" },
        ...(lead ? [{ href: "/files/dashboard", label: "Summary" }] : []),
      ]]} />
    </FilesFrame>
  );
}
