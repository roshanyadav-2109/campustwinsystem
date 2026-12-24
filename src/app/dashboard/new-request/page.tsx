import Link from "next/link";
import { guardTab, roleCanOpen } from "@/lib/access";
import { getSession } from "@/lib/session";
import { createClient } from "@/lib/supabase/server";
import { Btn, PageHead } from "@/ui/parts";
import { Icon, type IconName } from "@/ui/kit";

// One place to start any request. Each entry opens the page that already handles it; only pages this person's role,
// edition and modules can open are listed, so nothing leads to a "no access" screen. The common ones are in view, the rare ones under More.
type Item = { label: string; hint: string; href: string; icon: IconName; he?: boolean; /** common: always in view; the others are under More */ often?: boolean };

const ITEMS: Item[] = [
  { label: "Certificate", hint: "Bonafide, transfer, character, fee", href: "/dashboard/certificates", icon: "certificate", often: true },
  { label: "Apply for leave", hint: "Days you will be away", href: "/dashboard/leave", icon: "calendar-minus", often: true },
  { label: "Correct my attendance", hint: "Marked absent by mistake", href: "/dashboard/attendance", icon: "user-check", often: true },
  { label: "Medical or event absence", hint: "With a proof, so it is not counted absent", href: "/dashboard/leave", icon: "first-aid", he: true, often: true },
  { label: "Fee extension or fee letter", hint: "More time to pay, or a letter for a bank", href: "/dashboard/fees", icon: "receipt", often: true },
  { label: "Grievance", hint: "Tell the institution about a problem", href: "/dashboard/grievances", icon: "chat-text", often: true },
  { label: "Revaluation or a copy of the script", hint: "After the result is out", href: "/dashboard/results", icon: "exam", he: true, often: true },
  { label: "Medical absence in an exam", hint: "Apply with a proof", href: "/dashboard/leave", icon: "first-aid", he: true },
  { label: "Library", hint: "Hold a book or ask the librarian", href: "/dashboard/library", icon: "books" },
  { label: "Hostel pass, room or mess", hint: "Outing pass, complaint, meal changes", href: "/dashboard/hostel", icon: "buildings" },
  { label: "Bus or route", hint: "Your bus and stop", href: "/dashboard/transport", icon: "bus" },
  { label: "Forms", hint: "Forms the institution has opened", href: "/dashboard/forms", icon: "file-text" },
  { label: "General request to the office", hint: "Anything else", href: "/dashboard/my-requests", icon: "paper-plane-tilt", often: true },
  { label: "Who to contact", hint: "Phone and email of each office", href: "/dashboard/contacts", icon: "phone" },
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

  const items = ITEMS.filter((i) => (i.he === undefined || i.he === he) && can(i.href));
  const often = items.filter((i) => i.often), rare = items.filter((i) => !i.often);
  return (
    <div>
      <PageHead title="New request">{can("/dashboard/my-requests") && <Btn href="/dashboard/my-requests">My requests</Btn>}</PageHead>
      <Grid>{often.map((i) => <Choose key={`${i.label}${i.href}`} {...i} />)}</Grid>
      {types.length > 0 && (
        <section className="mt-8">
          <h2 className="t-h2 mb-3 text-ink-900">Ask the office</h2>
          <Grid>{types.map((t) => <Choose key={t.id} label={t.name} href={`/dashboard/my-requests?type=${t.id}`} icon="paper-plane-tilt" />)}</Grid>
        </section>
      )}
      {rare.length > 0 && (
        <details className="group mt-6">
          <summary className="inline-flex min-h-11 cursor-pointer list-none items-center gap-2 rounded-[8px] bg-panel px-4 text-[14px] font-semibold text-ink-900 hover:bg-[#e9e9e9] [&::-webkit-details-marker]:hidden">
            More<span className="group-open:rotate-180"><Icon name="caret-down" size={14} /></span>
          </summary>
          <div className="mt-3"><Grid>{rare.map((i) => <Choose key={`${i.label}${i.href}`} {...i} />)}</Grid></div>
        </details>
      )}
    </div>
  );
}

// as many in a row as fit, each only as big as its words
const Grid = ({ children }: { children: React.ReactNode }) => <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 lg:gap-4 min-[1600px]:grid-cols-4">{children}</ul>;

function Choose({ label, hint, href, icon }: { label: string; hint?: string; href: string; icon: IconName }) {
  return (
    <li>
      <Link href={href} className="flex h-full min-h-[72px] items-center gap-4 rounded-[8px] bg-panel px-5 py-3.5 text-ink-900 hover:bg-[#e9e9e9]">
        <Icon name={icon} size={24} />
        <span className="min-w-0 flex-1"><b className="block text-[15px] font-semibold leading-5">{label}</b>{hint && <span className="mt-0.5 block text-[14px] leading-5">{hint}</span>}</span>
        <Icon name="caret-right" size={14} />
      </Link>
    </li>
  );
}
