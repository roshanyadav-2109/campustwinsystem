import { headers } from "next/headers";
import { guardTab } from "@/lib/access";
import { getSession } from "@/lib/session";
import { createClient } from "@/lib/supabase/server";
import { getReference } from "@/lib/data/reference";
import { SettingsHead } from "@/components/settings/kit";
import { None } from "@/components/student/record-list";
import { ParentCodes, type CodeRow } from "./parent-codes";
import { canSetUp } from "@/lib/roles";

// Settings, Parent sign-up codes: print a slip per student; the parent scans the QR (or types the code) and joins as that
// child's parent with Google, Microsoft or a password and second step.
export default async function ParentCodesPage() {
  const denied = await guardTab("/dashboard/settings/parent-codes");
  if (denied) return denied;
  const s = (await getSession())!;
  const may = canSetUp(s) || s.isHead;
  const [ref, list] = await Promise.all([
    getReference(),
    may ? (await createClient()).rpc("parent_code_list" as never, { p_section: null, p_limit: 300 } as never) : Promise.resolve({ data: [] }),
  ]);
  const host = (await headers()).get("host") ?? "campustwin.org";
  const site = `${/^localhost/.test(host) ? "http" : "https"}://${host}`;
  if (!may) return <><SettingsHead title="Parent sign-up codes" /><None>Only the head, the office or the IT coordinator can make parent codes.</None></>;
  return (
    <ParentCodes site={site} school={s.school.name} sections={ref.sections.map((x) => ({ id: x.id, label: `${x.class?.name ?? ""}-${x.name}` }))}
      codes={((list.data ?? []) as unknown as CodeRow[])} />
  );
}
