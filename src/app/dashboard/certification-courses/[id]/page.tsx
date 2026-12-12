import { notFound } from "next/navigation";
import Link from "next/link";
import { guardTab } from "@/lib/access";
import { createClient } from "@/lib/supabase/server";
import { PageHeader } from "@/components/ui/page-header";
import { ManageCourse } from "@/components/cert-courses/manage";
import type { CcDetail, CcHome } from "@/components/cert-courses/types";

// One certification course for the people who run it (the coordinator, the HoD, the office) and the IQAC, who read it.
export default async function CertificationCoursePage({ params }: { params: Promise<{ id: string }> }) {
  const denied = await guardTab("/dashboard/certification-courses");
  if (denied) return denied;
  const { id } = await params;
  const n = Number(id);
  if (!Number.isInteger(n) || n < 1) notFound();
  const supabase = await createClient();
  const [{ data }, { data: home }] = await Promise.all([supabase.rpc("cc_course_get" as never, { p_id: n } as never), supabase.rpc("cc_home" as never)]);
  const d = data as unknown as CcDetail | null;
  if (!d) notFound();
  const verifyBase = `https://verify${process.env.NEXT_PUBLIC_HOST_SUFFIX || ""}.${process.env.NEXT_PUBLIC_BASE_DOMAIN || "campustwin.org"}/verify/`;
  return (
    <div className="max-w-5xl space-y-4">
      <p className="text-[13px]"><Link href="/dashboard/certification-courses" className="text-[#2a5ee0] hover:underline">All certification courses</Link></p>
      <PageHeader title={d.course.title} />
      <ManageCourse d={d} opts={(home as unknown as CcHome)?.create ?? null} verifyBase={verifyBase} />
    </div>
  );
}
