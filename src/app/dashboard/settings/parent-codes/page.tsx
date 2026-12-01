import { headers } from "next/headers";
import { guardTab } from "@/lib/access";
import { getSession } from "@/lib/session";
import { createClient } from "@/lib/supabase/server";
import { getReference } from "@/lib/data/reference";
import { PageHeader } from "@/components/ui/page-header";
import { ParentCodes, type CodeRow } from "./parent-codes";

// Settings, Parent sign-up codes: print a slip per student; the parent scans the QR (or types the code) and joins as that
// child's parent with Google, Microsoft or a password and second step.
export default async function ParentCodesPage() {
  const denied = await guardTab("/dashboard/settings/parent-codes");
  if (denied) return denied;
  const s = (await getSession())!;
  const may = s.staffRole === "office" || s.isHead || s.erpCoordinator;
  const [ref, list] = await Promise.all([
    getReference(),
    may ? (await createClient()).rpc("parent_code_list" as never, { p_section: null, p_limit: 300 } as never) : Promise.resolve({ data: [] }),
  ]);
  const host = (await headers()).get("host") ?? "campustwin.org";
  const site = `${/^localhost/.test(host) ? "http" : "https"}://${host}`;
  return (
    <div className="space-y-5">
      <PageHeader title="Parent sign-up codes" description="Give each family a slip with a one-time code and QR. The parent opens it, signs in with Google, Microsoft or a password, and is linked to their child. Codes are kept only in scrambled form, work once, and expire." />
      {may ? (
        <ParentCodes site={site} school={s.school.name} sections={ref.sections.map((x) => ({ id: x.id, label: `${x.class?.name ?? ""}-${x.name}` }))}
          codes={((list.data ?? []) as unknown as CodeRow[])} />
      ) : <p className="text-[14px] text-ink-500">Only the head, the office or the ERP coordinator can make parent codes.</p>}
    </div>
  );
}
