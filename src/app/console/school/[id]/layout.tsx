import { notFound } from "next/navigation";
import Link from "@/components/ui/hover-link";
import { can, consoleCanRead, getConsoleUser, getSupportGrant } from "@/lib/support";
import { SupportBeacon } from "@/components/console/support-forms";
import { createAdminClient } from "@/lib/supabase/admin";
import { Shell, PanelTitle } from "@/components/console/shell";
import { PanelLink, NavGroup } from "@/components/console/nav-link";
import { Crumbs } from "@/components/console/crumbs";
import { Dot } from "@/components/console/ui";
import type { IconName } from "@/components/console/icons";

const BASE = process.env.NEXT_PUBLIC_BASE_DOMAIN || "campustwin.org";

const ZONES: Record<string, string> = {
  students: "Students", staff: "Staff", guardians: "Guardians", access: "Login access",
  classes: "Classes and sections", attendance: "Attendance", exams: "Exams and marks",
  fees: "Fees", transport: "Transport", library: "Library",
  announcements: "Announcements", settings: "Settings",
  health: "Account health", issues: "Issues", tickets: "Tickets", "main-admin": "Main admin",
};
const GROUPS: { id: string; label: string; icon: IconName; items: string[] }[] = [
  { id: "people", label: "People", icon: "team", items: ["students", "staff", "guardians", "access"] },
  { id: "academics", label: "Academics", icon: "students", items: ["classes", "attendance", "exams"] },
  { id: "operations", label: "Operations", icon: "briefcase", items: ["fees", "transport", "library", "announcements"] },
  { id: "support", label: "Customer success", icon: "pulse", items: ["health", "issues", "tickets", "main-admin"] },
];

export default async function SchoolWorkspaceLayout({ params, children }: { params: Promise<{ id: string }>; children: React.ReactNode }) {
  const { id } = await params;
  const admin = createAdminClient();
  const { data: s } = await admin.from("school").select("id, name, slug, status, university_id").eq("id", Number(id)).maybeSingle();
  if (!s) notFound();
  // Owner / Admin: every institution. Customer success and Onboarding read the institutions assigned to them, no grant
  // needed (owner, 10 Dec 2026; 0972); Customer success still needs the institution's "can make changes" grant to change
  // anything (0265/0273), Onboarding sets up its assigned institutions (1001). Every other role is refused here.
  const user = await getConsoleUser();
  if (!user || !(await consoleCanRead(s.id))) return <NoSupportAccess name={s.name} />;
  const support = user.scoped;
  const setup = can(user, "inst.setup");
  const grant = support && !setup ? await getSupportGrant(user.email, s.id) : null;
  const { data: uni } = s.university_id
    ? await admin.from("university").select("id, name").eq("id", s.university_id).maybeSingle()
    : { data: null };
  const base = `/console/school/${s.id}`;
  const trail = [
    { label: "Institutions", href: "/console/institutions" },
    ...(uni ? [{ label: uni.name, href: `/console/university/${uni.id}` }] : []),
    { label: s.name, href: base },
  ];

  return (
    <Shell
      crumbs={<Crumbs trail={trail} base={base} zones={ZONES} />}
      panel={
        <>
          <PanelTitle
            title={s.name}
            sub={<span className="flex items-center gap-1.5 font-mono"><Dot tone={s.status === "active" ? "ok" : "warn"} />{s.slug}.{BASE}</span>}
          />
          <div className="space-y-0.5">
            <PanelLink href={base} exact icon="overview" label="Overview" />
            {GROUPS.map((g) => (
              <NavGroup key={g.id} id={`school-${g.id}`} label={g.label} icon={g.icon} hrefs={g.items.map((seg) => `${base}/${seg}`)}>
                {g.items.map((seg) => <PanelLink key={seg} sub href={`${base}/${seg}`} label={ZONES[seg]} />)}
              </NavGroup>
            ))}
            <div className="pt-1"><PanelLink href={`${base}/settings`} icon="settings" label="Settings" /></div>
          </div>
        </>
      }
    >
      {support && (
        <div className="mb-4 rounded-md border border-amber-300 bg-amber-50 px-4 py-2.5 text-[13px] text-amber-900">
          {setup
            ? <>You are setting up this institution (Onboarding).</>
            : grant?.canWrite
            ? <>You can see and change this institution: changes allowed by the institution until {istTime(grant.expiresAt)}.</>
            : <>You can see this institution as its support person. To change anything, ask the institution for &quot;can make changes&quot; access.</>}
          {" "}Everything you open is recorded in its access log.
          <SupportBeacon schoolId={s.id} />
        </div>
      )}
      {children}
    </Shell>
  );
}

const IST = 5.5 * 3600_000;
const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
function istTime(iso: string) {
  const d = new Date(new Date(iso).getTime() + IST); const h = d.getUTCHours();
  return `${d.getUTCDate()} ${MON[d.getUTCMonth()]}, ${h % 12 || 12}:${String(d.getUTCMinutes()).padStart(2, "0")} ${h < 12 ? "am" : "pm"}`;
}

function NoSupportAccess({ name }: { name: string }) {
  return (
    <div className="mx-auto max-w-lg px-6 py-16 text-center">
      <h1 className="text-[22px] font-semibold text-cx-text">You can&apos;t open {name}</h1>
      <p className="mt-2 text-[14px] text-cx-text-2">Your role does not open institutions, or this one is not assigned to you. Ask an Owner or Admin.</p>
      <Link href="/console" className="mt-5 inline-block rounded-md bg-cx-text px-4 py-2 text-[13px] font-medium text-white hover:bg-black">Console home</Link>
    </div>
  );
}
