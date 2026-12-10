import Link from "next/link";
import { redirect } from "next/navigation";
import { getOpsCtx } from "@/lib/context";
import { itRpc } from "@/lib/it";
import { PageHeader, Section } from "@/components/ui";

export const metadata = { title: "IT" };
export const dynamic = "force-dynamic";

type Issue = { key: string; count: number };

// The IT coordinator's home in Operations (0975): settings and fixes, never hostel, mess or transport records or money.
export default async function ItHome() {
  const ctx = await getOpsCtx();
  if (!ctx.it) redirect("/home");
  const issues = await itRpc<{ rows: Issue[] }>(ctx, "it_issues", { p_org: ctx.orgId });
  const open = (issues.data?.rows ?? []).filter((r) => Number(r.count) > 0).length;
  const cards: { href: string; title: string; text: string }[] = [
    { href: "/it/issues", title: "Issues", text: issues.missing ? "Problems across your institution's products. Not available yet." : open ? `${open} ${open === 1 ? "problem needs" : "problems need"} a look.` : "Nothing needs a look right now." },
    { href: "/units", title: "Units and staff access", text: "Hostels, gates, stores and the other units, and who works in them (staff and viewers). Heads are given by the principal, the office or the Operations Head." },
    { href: "/it/sign-in-help", title: "Sign-in help", text: "Set-password links, 2-step resets and signed-in devices for Operations staff." },
    { href: "/machines", title: "Attendance machines", text: "Student machines, their secrets and places, machine settings and unknown codes." },
    { href: "/settings", title: "Settings", text: "Which areas are switched on for this campus." },
    { href: "/settings/campuses", title: "Campus links", text: "Which organisation each campus uses in every product. The main admin approves changes." },
    { href: "/it/tickets", title: "Tickets to Eternity", text: "Ask Eternity for help and follow the replies." },
  ];
  return (
    <div className="max-w-[960px]">
      <PageHeader title="IT" sub={`${ctx.school.name}. You change settings and fix sign-in problems. Hostel, mess, transport and student records stay with their heads.`} />
      <div className="grid gap-4 sm:grid-cols-2">
        {cards.map((c) => (
          <Section key={c.href}>
            <Link href={c.href} className="block">
              <p className="text-[15px] font-semibold text-cx-text hover:underline">{c.title}</p>
              <p className="mt-1 text-[13px] text-cx-muted">{c.text}</p>
            </Link>
          </Section>
        ))}
      </div>
    </div>
  );
}
