import Link from "next/link";
import { requireIt } from "@/lib/context";
import { itRpc } from "@/lib/it";
import { PageHeader, Section } from "@/components/ui";

export const metadata = { title: "IT" };
export const dynamic = "force-dynamic";

type Issue = { key: string; count: number };

// The IT coordinator's home in HR (0974): settings and fixes, never employee records, salaries or leave.
export default async function ItHome() {
  const ctx = await requireIt();
  const issues = await itRpc<{ rows: Issue[] }>(ctx, "it_issues", { p_org: ctx.org.id });
  const open = (issues.data?.rows ?? []).filter((r) => Number(r.count) > 0).length;
  const cards: { href: string; title: string; text: string }[] = [
    { href: "/it/issues", title: "Issues", text: issues.missing ? "Problems across your institution's products. Not available yet." : open ? `${open} ${open === 1 ? "problem needs" : "problems need"} a look.` : "Nothing needs a look right now." },
    { href: "/settings/roles", title: "Roles", text: "Give and remove HR Executive, Payroll and Accounts. An HR Head is made by the account owner." },
    { href: "/it/sign-in-help", title: "Sign-in help", text: "Set-password links, 2-step resets and signed-in devices." },
    { href: "/settings/developer", title: "API keys and webhooks", text: "Keys for your own software, and addresses HR sends events to." },
    { href: "/it/machines", title: "Attendance machines", text: "Add, rename, switch off, new secrets, allowed addresses, and linking unknown machine codes." },
    { href: "/settings/campuses", title: "Campus links", text: "Which HR organisation each campus uses. The main admin approves changes." },
    { href: "/it/tickets", title: "Tickets to Eternity", text: "Ask Eternity for help and follow the replies." },
  ];
  return (
    <div className="max-w-[960px]">
      <PageHeader title="IT" sub={`${ctx.org.name}. You change settings and fix sign-in problems. Employee records, salaries and leave stay with the HR office.`} />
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
