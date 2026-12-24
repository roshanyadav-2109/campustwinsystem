import Link from "next/link";
import { redirect } from "next/navigation";
import { guardTab } from "@/lib/access";
import { createClient } from "@/lib/supabase/server";
import { PageHeader } from "@/components/ui/page-header";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty";
import { day, StatusDot } from "@/components/graduation/bits";
import { MyProjects } from "@/components/projects/student-project";
import { ExportProjects, NewProject } from "@/components/projects/home";
import type { ProjectHome } from "@/components/projects/types";

const ROLE: Record<string, string> = { manager: "You run it", guide: "You guide", panel: "Review panel", reader: "View only", student: "" };

// Final-year and semester projects (0980), colleges and universities: groups, topics, guides, reviews, viva, marks into the course.
export default async function ProjectsPage() {
  const denied = await guardTab("/dashboard/projects");
  if (denied) return denied;
  const { data } = await (await createClient()).rpc("project_home" as never);
  const d = (data ?? { on: false }) as unknown as ProjectHome;
  if (!d.on) return <EmptyState art="no-results" title="Projects are for colleges and universities" hint="Schools run class projects as assignments under Homework." />;
  const list = d.offerings ?? [];
  // a student with one project goes straight to it
  if (d.student && !d.staff && list.length === 1) redirect(`/dashboard/projects/${list[0].id}`);
  if (d.student && !d.staff) return <MyProjects list={list} />;
  return (
    <div className="max-w-5xl space-y-4">
      <PageHeader title="Projects" description="Final-year and semester projects: groups, guides, reviews and marks." actions={d.export ? <ExportProjects /> : undefined} />
      <Card>
        <CardHeader title={d.student && !d.staff ? "My projects" : "Projects"} />
        {list.length === 0 ? (
          <CardBody><p className="text-[13.5px] text-ink-500">{d.student && !d.staff ? "No project for you this semester yet." : "No projects yet."}</p></CardBody>
        ) : (
          <ul className="divide-y divide-hair">
            {list.map((o) => (
              <li key={o.id} className="flex flex-wrap items-center justify-between gap-3 px-6 py-3">
                <div className="min-w-0">
                  <Link href={`/dashboard/projects/${o.id}`} className="text-[14px] font-medium text-[#2a5ee0] hover:underline">{o.title}</Link>
                  <p className="mt-0.5 text-[12.5px] text-ink-500">
                    {o.course}, {o.credits} credits, {o.semester} semester ({day(o.starts_on)} to {day(o.ends_on)}){o.department ? `, ${o.department}` : ""}
                    {o.coordinator ? `, coordinator ${o.coordinator}` : ""}
                  </p>
                </div>
                <div className="flex items-center gap-4 text-[13px] text-ink-700">
                  {o.role !== "student" && <span>{o.groups} group{o.groups === 1 ? "" : "s"}</span>}
                  {ROLE[o.role] && <span className="text-ink-500">{ROLE[o.role]}</span>}
                  {o.role === "student" && <span>{o.my_group ? "In a group" : "Not in a group yet"}</span>}
                  <StatusDot tone={o.status === "open" ? "ok" : "none"}>{o.status === "open" ? "Open" : "Closed"}</StatusDot>
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>
      {d.create && (
        <Card>
          <CardHeader title="Start a project" />
          <CardBody><NewProject create={d.create} /></CardBody>
        </Card>
      )}
    </div>
  );
}
