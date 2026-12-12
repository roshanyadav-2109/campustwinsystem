import Link from "next/link";
import { guardTab, roleCanOpen } from "@/lib/access";
import { getSession } from "@/lib/session";
import { createClient } from "@/lib/supabase/server";
import { PageHeader } from "@/components/ui/page-header";
import { Card, CardBody, CardHeader } from "@/components/ui/card";

// One place to start any request. Each entry opens the page that already handles it; only pages this person's role,
// edition and modules can open are listed, so nothing leads to a "no access" screen.
type Item = { label: string; hint: string; href: string; he?: boolean; school?: boolean };
type Group = { title: string; items: Item[] };

const GROUPS: Group[] = [
  { title: "Certificates", items: [
    { label: "Certificate", hint: "Bonafide, transfer, character, fee and others", href: "/dashboard/certificates" },
  ] },
  { title: "Leave and attendance", items: [
    { label: "Apply for leave", hint: "Days you will be away", href: "/dashboard/leave" },
    { label: "Medical or event absence", hint: "With a proof, so it is not counted absent", href: "/dashboard/leave", he: true },
    { label: "Correct my attendance", hint: "Marked absent by mistake", href: "/dashboard/attendance" },
  ] },
  { title: "Hostel and transport", items: [
    { label: "Hostel pass, room or mess", hint: "Outing pass, complaint, meal changes", href: "/dashboard/hostel" },
    { label: "Bus or route", hint: "Your bus and stop", href: "/dashboard/transport" },
  ] },
  { title: "Library", items: [
    { label: "Library", hint: "Hold a book or ask the librarian", href: "/dashboard/library" },
  ] },
  { title: "Exams", items: [
    { label: "Revaluation or a copy of the script", hint: "After the result is out", href: "/dashboard/results", he: true },
    { label: "Medical absence in an exam", hint: "Apply with a proof", href: "/dashboard/leave", he: true },
  ] },
  { title: "Fees", items: [
    { label: "Fee extension or fee letter", hint: "More time to pay, or a letter for a bank", href: "/dashboard/fees" },
  ] },
  { title: "Complaint", items: [
    { label: "Grievance", hint: "Tell the institution a problem, in private if you wish", href: "/dashboard/grievances" },
  ] },
  { title: "Other", items: [
    { label: "Forms", hint: "Forms the institution has opened", href: "/dashboard/forms" },
    { label: "General request to the office", hint: "Anything else", href: "/dashboard/my-requests" },
    { label: "Who to contact", hint: "Phone and email of each office", href: "/dashboard/contacts" },
  ] },
];

export default async function NewRequestPage() {
  const denied = await guardTab("/dashboard/new-request");
  if (denied) return denied;
  const session = await getSession();
  if (!session) return null;
  const he = !!session.school.higherEd;
  const can = (href: string) => roleCanOpen(session.navRole, href, session.school.modules, session.school.edition, session.accessTypes);

  // the institution's own request types (students and staff): each opens the form with that type chosen
  let types: { id: number; name: string }[] = [];
  if (can("/dashboard/my-requests")) {
    const { data } = await (await createClient()).rpc("desk_my_requests" as never, { p_product: "campustwin", p_org: null } as never);
    const d = (data ?? null) as { on?: boolean; form_open?: boolean; types?: { id: number; name: string }[] } | null;
    if (d?.on && d.form_open !== false) types = d.types ?? [];
  }

  const seen = new Set<string>();
  const groups = GROUPS.map((g) => ({
    title: g.title,
    items: g.items.filter((i) => (i.he === undefined || i.he === he) && can(i.href)).filter((i) => { const k = `${i.label}|${i.href}`; if (seen.has(k)) return false; seen.add(k); return true; }),
  })).filter((g) => g.items.length > 0);

  return (
    <div className="max-w-3xl space-y-4">
      <PageHeader title="New request" actions={can("/dashboard/my-requests") ? <Link href="/dashboard/my-requests" className="text-[13.5px] text-[#2a5ee0] hover:underline">My requests</Link> : undefined} />
      {types.length > 0 && (
        <Card>
          <CardHeader title="Ask the office" />
          <CardBody>
            <div className="flex flex-wrap gap-1.5">
              {types.map((t) => (
                <Link key={t.id} href={`/dashboard/my-requests?type=${t.id}`} className="rounded-md border border-hair px-2.5 py-1 text-[13px] text-ink-700 hover:border-ink-500">{t.name}</Link>
              ))}
            </div>
          </CardBody>
        </Card>
      )}
      {groups.map((g) => (
        <Card key={g.title}>
          <CardHeader title={g.title} />
          <ul className="divide-y divide-hair">
            {g.items.map((i) => (
              <li key={`${i.label}${i.href}`}>
                <Link href={i.href} className="flex items-center justify-between gap-3 px-4 py-3 hover:bg-panel">
                  <span className="min-w-0"><span className="block text-[14px] font-medium text-ink-900">{i.label}</span><span className="block text-[12.5px] text-ink-500">{i.hint}</span></span>
                  <span aria-hidden className="text-ink-500">›</span>
                </Link>
              </li>
            ))}
          </ul>
        </Card>
      ))}
    </div>
  );
}
