import { consoleCanRead, logSupport } from "@/lib/support";
import { createAdminClient } from "@/lib/supabase/admin";
import { csvResponse } from "@/lib/console/csv";

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  // owners, or a support officer while the institution allows it (0265; logged in its access log)
  const user = await consoleCanRead(Number(id));
  if (!user) return new Response("Forbidden", { status: 403 });
  if (user.kind === "support") await logSupport(user.email, Number(id), "export", "Downloaded the staff list from the CampusTwin console");
  const schoolId = Number(id);
  const admin = createAdminClient();
  const { data: school } = await admin.from("school").select("slug").eq("id", schoolId).maybeSingle();
  if (!school) return new Response("Not found", { status: 404 });
  const { data } = await admin.from("staff").select("employee_code, full_name, role, email, phone").eq("school_id", schoolId).order("full_name").limit(5000);
  return csvResponse(
    `${school.slug}-staff-${new Date().toISOString().slice(0, 10)}.csv`,
    ["Employee code", "Name", "Role", "Email", "Phone"],
    (data ?? []).map((s) => [s.employee_code, s.full_name, s.role, s.email, s.phone]),
  );
}
