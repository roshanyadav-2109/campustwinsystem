import { redirect } from "next/navigation";
import { guardTab } from "@/lib/access";
import { createClient } from "@/lib/supabase/server";
import { None } from "@/components/student/record-list";
import { PageHead } from "@/ui/parts";
import { MyProjects } from "@/components/projects/student-project";
import { ProjectsHome } from "@/components/projects/home";
import type { ProjectHome } from "@/components/projects/types";

// Final-year and semester projects (0980), colleges and universities: groups, topics, guides, reviews, viva, marks into the course.
export default async function ProjectsPage() {
  const denied = await guardTab("/dashboard/projects");
  if (denied) return denied;
  const { data } = await (await createClient()).rpc("project_home" as never);
  const d = (data ?? { on: false }) as unknown as ProjectHome;
  if (!d.on) return <div><PageHead title="Projects" /><None art="no-access">Projects are for colleges and universities. Schools run class projects under Homework.</None></div>;
  const list = d.offerings ?? [];
  // a student with one project goes straight to it
  if (d.student && !d.staff && list.length === 1) redirect(`/dashboard/projects/${list[0].id}`);
  if (d.student && !d.staff) return <MyProjects list={list} />;
  return <ProjectsHome list={list} create={d.create ?? null} canExport={!!d.export} />;
}
