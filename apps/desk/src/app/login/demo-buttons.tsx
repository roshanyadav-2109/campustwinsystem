import { ActionForm, Submit } from "@/components/action-form";
import { DEMO_ROLES } from "@/lib/demo";
import { serviceClient } from "@/lib/service";
import { demoSignIn } from "./demo-actions";

// One button per staff role: a fictional college with staff and student requests, to look around without signing up.
// Requesters never sign in to Desk, so their view is two links: the public form and a sample tracking page.
export async function DemoButtons() {
  let code: string | null = null;
  let token: string | null = null;
  try {
    const svc = serviceClient("desk");
    const { data: site } = await svc.from("demo_site" as never).select("org_id").maybeSingle();
    const org = (site as { org_id?: string } | null)?.org_id;
    if (org) {
      const [{ data: s }, { data: t }] = await Promise.all([
        svc.from("settings").select("public_code").eq("org_id", org).maybeSingle(),
        svc.from("ticket").select("public_token").eq("org_id", org).order("id", { ascending: false }).limit(1).maybeSingle(),
      ]);
      code = (s as { public_code?: string } | null)?.public_code ?? null;
      token = (t as { public_token?: string } | null)?.public_token ?? null;
    }
  } catch { /* the demo links simply do not show */ }
  return (
    <section className="mt-6" aria-labelledby="demo-heading">
      <h2 id="demo-heading" className="text-[14px] font-semibold text-cx-text">Try a demo role</h2>
      <p className="mb-3 mt-0.5 text-[12.5px] leading-5 text-cx-muted">A fictional college with student and staff requests across HR, Finance, IT, Exams and Hostel teams. Pick a role to look around; nothing here is real, and the demo resets every night.</p>
      <div className="grid grid-cols-1 gap-2">
        {DEMO_ROLES.map((r) => (
          <ActionForm key={r.key} action={demoSignIn}>
            <input type="hidden" name="role" value={r.key} />
            <Submit pending="Signing in" className="flex w-full flex-col items-start rounded-md border border-cx-line bg-cx-card px-3 py-2 text-left hover:bg-cx-raised disabled:opacity-60">
              <span className="text-[13.5px] font-medium text-cx-text">{r.label}</span>
              <span className="text-[12px] text-cx-muted">{r.note}</span>
            </Submit>
          </ActionForm>
        ))}
        {code && (
          <div className="rounded-md border border-cx-line bg-cx-card px-3 py-2">
            <p className="text-[13.5px] font-medium text-cx-text">A requester (a student, parent or staff member)</p>
            <p className="text-[12px] text-cx-muted">They never sign in. They use the public form and a tracking link.</p>
            <p className="mt-1 text-[13px]">
              <a href={`/help/${code}`} className="font-medium text-cx-link hover:underline">Open the request form</a>
              {token && <> · <a href={`/t/${token}`} className="font-medium text-cx-link hover:underline">Open a sample tracking page</a></>}
            </p>
          </div>
        )}
      </div>
    </section>
  );
}
