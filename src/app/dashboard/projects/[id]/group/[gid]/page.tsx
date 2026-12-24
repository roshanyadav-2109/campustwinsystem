import { guardTab } from "@/lib/access";
import { createClient } from "@/lib/supabase/server";
import { None } from "@/components/student/record-list";
import { PageHead } from "@/ui/parts";
import { GroupView } from "@/components/projects/group";
import { MyGroup } from "@/components/projects/student-project";
import type { Group, ProjectHome } from "@/components/projects/types";

const missing = <div><PageHead title="Group" back={{ href: "/dashboard/projects", label: "Projects" }} /><None>You can open your own group, the groups you guide, and those whose review panel you sit on.</None></div>;

// One project group (0980): members, topic, guide, reviews and marks, files, weekly log.
export default async function ProjectGroupPage({ params }: { params: Promise<{ id: string; gid: string }> }) {
  const denied = await guardTab("/dashboard/projects");
  if (denied) return denied;
  const { gid } = await params;
  const g = Number(gid);
  if (!Number.isInteger(g) || g <= 0) return missing;
  const supabase = await createClient();
  const { data } = await supabase.rpc("project_group_get" as never, { p_group: g } as never);
  const d = data as unknown as Group | null;
  if (!d) return missing;
  if (!d.me.staff_id) {
    const { data: home } = await supabase.rpc("project_home" as never);
    return <MyGroup g={d} many={((home as unknown as ProjectHome | null)?.offerings?.length ?? 0) > 1} />;
  }
  return <GroupView g={d} />;
}
