import Link from "next/link";
import { redirect } from "next/navigation";
import { guardTab } from "@/lib/access";
import { createClient } from "@/lib/supabase/server";
import { PageHeader } from "@/components/ui/page-header";
import { EmptyState } from "@/components/ui/empty";
import { ProjectWithoutGroup } from "@/components/projects/student-project";
import { OfferingWorkspace } from "@/components/projects/offering";
import type { Offering, ProjectHome } from "@/components/projects/types";

// One project (0980): staff see the workspace for their part in it (run it, guide, sit on a panel);
// a student in a group goes to the group, otherwise sees how to form or join one.
export default async function ProjectPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ tab?: string }> }) {
  const denied = await guardTab("/dashboard/projects");
  if (denied) return denied;
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  const oid = Number(id);
  if (!Number.isInteger(oid) || oid <= 0) return <EmptyState art="no-results" title="Project not found" />;
  const supabase = await createClient();
  const { data } = await supabase.rpc("project_offering_get" as never, { p_id: oid } as never);
  const o = data as unknown as Offering | null;
  if (!o) return <EmptyState art="no-results" title="Project not found" hint="It may be another department's, or you are not part of it." />;
  const studentView = !o.me.staff_id && !!o.me.student_id;
  if (studentView && o.me.my_group) redirect(`/dashboard/projects/${o.id}/group/${o.me.my_group}`);
  if (studentView) {
    // the way back only where the list has more than this one: with one project the list leads straight here
    const { data: home } = await supabase.rpc("project_home" as never);
    return <ProjectWithoutGroup o={o} many={((home as unknown as ProjectHome | null)?.offerings?.length ?? 0) > 1} />;
  }
  return (
    <div className="max-w-6xl space-y-4">
      <p className="text-[13px] text-ink-500"><Link href="/dashboard/projects" className="hover:underline">Projects</Link></p>
      <PageHeader title={o.title} description={`${o.course.code} ${o.course.name}`} />
      <OfferingWorkspace o={o} tab={sp.tab ?? ""} />
    </div>
  );
}
