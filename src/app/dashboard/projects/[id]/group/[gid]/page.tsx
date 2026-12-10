import Link from "next/link";
import { guardTab } from "@/lib/access";
import { createClient } from "@/lib/supabase/server";
import { PageHeader } from "@/components/ui/page-header";
import { EmptyState } from "@/components/ui/empty";
import { GroupView } from "@/components/projects/group";
import type { Group } from "@/components/projects/types";

// One project group (0980): members, topic, guide, reviews and marks, files, weekly log.
export default async function ProjectGroupPage({ params }: { params: Promise<{ id: string; gid: string }> }) {
  const denied = await guardTab("/dashboard/projects");
  if (denied) return denied;
  const { gid } = await params;
  const g = Number(gid);
  if (!Number.isInteger(g) || g <= 0) return <EmptyState art="no-results" title="Group not found" />;
  const { data } = await (await createClient()).rpc("project_group_get" as never, { p_group: g } as never);
  const d = data as unknown as Group | null;
  if (!d) return <EmptyState art="no-results" title="Group not found" hint="You can open your own group, the groups you guide, and groups whose review panel you sit on." />;
  const staff = !!d.me.staff_id;
  return (
    <div className="max-w-5xl space-y-4">
      <p className="text-[13px] text-ink-500">
        <Link href="/dashboard/projects" className="hover:underline">Projects</Link>
        {staff && <> / <Link href={`/dashboard/projects/${d.offering_id}?tab=groups`} className="hover:underline">{d.offering}</Link></>}
      </p>
      <PageHeader title={d.title ? `${d.name}: ${d.title}` : d.name} description={d.offering} />
      <GroupView g={d} />
    </div>
  );
}
