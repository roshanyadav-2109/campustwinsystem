import { notFound } from "next/navigation";
import { guardTab } from "@/lib/access";
import { createClient } from "@/lib/supabase/server";
import { ManageCourse } from "@/components/cert-courses/manage";
import type { CcDetail, CcHome } from "@/components/cert-courses/types";

// One certification course for the people who run it (the coordinator, the HoD, the office) and the IQAC, who read it.
export default async function CertificationCoursePage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ view?: string }> }) {
  const denied = await guardTab("/dashboard/certification-courses");
  if (denied) return denied;
  const [{ id }, { view }] = await Promise.all([params, searchParams]);
  const n = Number(id);
  if (!Number.isInteger(n) || n < 1) notFound();
  const supabase = await createClient();
  const [{ data }, { data: home }] = await Promise.all([supabase.rpc("cc_course_get" as never, { p_id: n } as never), supabase.rpc("cc_home" as never)]);
  const d = data as unknown as CcDetail | null;
  if (!d) notFound();
  const verifyBase = `https://verify${process.env.NEXT_PUBLIC_HOST_SUFFIX || ""}.${process.env.NEXT_PUBLIC_BASE_DOMAIN || "campustwin.org"}/verify/`;
  return <ManageCourse d={d} opts={(home as unknown as CcHome)?.create ?? null} verifyBase={verifyBase} view={view === "sessions" || view === "result" ? view : "students"} />;
}
