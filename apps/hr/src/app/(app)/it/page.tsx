import Link from "next/link";
import { requireIt } from "@/lib/context";
import { itRpc } from "@/lib/it";
import { PageHeader, Section } from "@/components/ui";

export const metadata = { title: "IT home" };
export const dynamic = "force-dynamic";

type Issue = { key: string; count: number };

// The IT coordinator's home in HR (0974): settings and fixes, never employee records, salaries or leave.
export default async function ItHome() {
  const ctx = await requireIt();
  const issues = await itRpc<{ rows: Issue[] }>(ctx, "it_issues", { p_org: ctx.org.id });
  const open = (issues.data?.rows ?? []).filter((r) => Number(r.count) > 0).length;
  const cards: { href: string; title: string; text: string }[] = [
    { href: "/it/issues", title: "Problems", text: issues.missing ? "This list is not ready yet." : open ? `${open} ${open === 1 ? "problem needs" : "problems need"} a look.` : "No problems right now." },
    { href: "/settings/roles", title: "Roles", text: "Give and remove HR Executive, Payroll and Accounts roles." },
    { href: "/it/sign-in-help", title: "Help someone sign in", text: "Password links, 2-step resets and signed-in computers." },
    { href: "/settings/developer", title: "Connect other software", text: "For connecting your own software." },
    { href: "/it/machines", title: "Attendance machines", text: "Add machines and link codes we do not know." },
    { href: "/settings/campuses", title: "Link campuses", text: "Which HR account each campus uses." },
    { href: "/it/tickets", title: "Ask Eternity for help", text: "Ask Eternity for help and follow the replies." },
  ];
  return (
    <div className="max-w-[960px]">
      <PageHeader title="IT home" sub={`${ctx.org.name}. You change settings and fix sign-in problems. Staff records, salaries and leave stay with the HR office.`} />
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
