import Link from "next/link";
import { requireIt } from "@/lib/context";
import { itRpc } from "@/lib/it";
import { PageHeader, Section } from "@/components/ui";

export const metadata = { title: "IT home" };
export const dynamic = "force-dynamic";

type Issue = { key: string; count: number };

// The IT coordinator's home in Finance (0973): settings and fixes, never the books.
export default async function ItHome() {
  const ctx = await requireIt();
  const issues = await itRpc<{ rows: Issue[] }>(ctx, "it_issues", { p_org: ctx.org.id });
  const open = (issues.data?.rows ?? []).filter((r) => Number(r.count) > 0).length;
  const cards: { href: string; title: string; text: string }[] = [
    { href: "/it/issues", title: "Issues", text: issues.missing ? "Problems across your institution's products. Not available yet." : open ? `${open} ${open === 1 ? "problem needs" : "problems need"} a look.` : "Nothing needs a look right now." },
    { href: "/settings/roles", title: "People and roles", text: "Give and remove Finance roles. A Finance Head or an Approver is made by the account owner." },
    { href: "/it/sign-in-help", title: "Help someone sign in", text: "Set-password links, 2-step resets and signed-in devices." },
    { href: "/settings/developer", title: "Connect other software", text: "Keys for your own software, and addresses Finance sends events to." },
    { href: "/it/gateways", title: "Set up online payment", text: "Gateway keys, test or live mode, the webhook secret and a connection test." },
    { href: "/settings/campuses", title: "Link campuses", text: "Which Finance organisation each campus uses. The main admin approves changes." },
    { href: "/it/tickets", title: "Ask Eternity for help", text: "Ask Eternity for help and follow the replies." },
  ];
  return (
    <div className="max-w-[960px]">
      <PageHeader title="IT home" sub={`${ctx.org.name}. You change settings and fix sign-in problems. Fees, vouchers and reports stay with the finance team.`} />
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
