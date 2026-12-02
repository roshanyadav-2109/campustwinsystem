import Link from "next/link";
import { getCtx } from "@/lib/context";
import { NAV } from "@/lib/nav";
import { PageHeader, Section } from "@/components/ui";
import { StudentDashboard } from "@/components/student-dashboard";
import { OfficeToday, StudentToday } from "@/components/today";

export const metadata = { title: "Home" };
export const dynamic = "force-dynamic";

// Home for every audience: a short list of where to go. Packages add their own dashboards on their pages (office dashboard,
// student home, recruiter home) and their sidebar lines; this page only points at what the person can open.
export default async function Home() {
  const ctx = await getCtx();
  const links = NAV.filter((e) => e.show(ctx) && e.group !== "Organisation");
  const who = ctx.isOffice ? "the placement office" : ctx.isRecruiter ? "your company's recruiting team" : ctx.isStudent ? "your placement" : "";
  return (
    <div className="max-w-[960px] space-y-4">
      <PageHeader title={ctx.brand.name} sub={who ? `Signed in for ${who}.` : undefined} />
      {ctx.isHead && !ctx.campuses.length && (
        <p role="status" className="rounded-md border border-cx-line bg-cx-card px-4 py-2.5 text-[13.5px] text-cx-text-2">
          Start with <Link href="/office/settings" className="font-medium text-cx-link hover:underline">Settings</Link>: your campuses and departments, then add your team.
        </p>
      )}
      {(ctx.isStaff || ctx.isFaculty) && <OfficeToday ctx={ctx} />}
      {ctx.isStudent && <StudentToday ctx={ctx} />}
      {ctx.isStudent && <StudentDashboard ctx={ctx} />}
      <Section title="Open" flush>
        {links.length ? (
          <ul className="divide-y divide-cx-line">
            {links.map((e) => (
              <li key={e.href}><Link href={e.href} className="block px-5 py-3 text-[14px] text-cx-text hover:bg-cx-raised">{e.label}<span className="ml-2 text-[12.5px] text-cx-muted">{e.group}</span></Link></li>
            ))}
          </ul>
        ) : <p className="px-5 py-6 text-[13.5px] text-cx-muted">Nothing to open yet. The placement office is still setting things up.</p>}
      </Section>
    </div>
  );
}
