import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase";
import { serviceClient } from "@/lib/service";
import { btnGhost, btnPrimary, linkCls } from "@/components/ui";

// The product page for signed-out visitors. Signed-in people go straight to their work.
export const dynamic = "force-dynamic";
export const metadata = {
  title: { absolute: "Eternity HR: people, attendance, leave and payroll" },
  description: "Employee records, attendance, leave, payroll and statutory returns for schools, colleges, universities and businesses in India.",
  robots: { index: true, follow: true },
};

type Plan = { code: string; name: string; price_paise: number; period: string; free_employees: number; modules: string[] };

const MODULE_LABEL: Record<string, string> = {
  people: "Employee records", attendance: "Attendance", leave: "Leave", payroll: "Payroll",
  statutory: "PF, ESI, Professional Tax and TDS", recruitment: "Recruitment", appraisal: "Review and promotion",
};
const label = (m: string) => MODULE_LABEL[m] ?? m.replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase());

// Plans and prices come from the plan table; if it cannot be read the page still shows, without prices.
async function loadPlans(): Promise<Plan[]> {
  try {
    const { data } = await serviceClient("hr").rpc("public_plans");
    return Array.isArray(data) ? (data as Plan[]) : [];
  } catch {
    return [];
  }
}

const rupees = (paise: number) => "₹" + (paise / 100).toLocaleString("en-IN", { maximumFractionDigits: 2 });

const AREAS: { title: string; text: string }[] = [
  { title: "People", text: "One record for every employee: personal and statutory details, family, qualifications, past employment, documents, a service book that only grows, and offer, appointment and relieving letters. Import your staff from Excel." },
  { title: "Attendance and leave", text: "Shifts and rosters, check-ins from a phone or a QR point, regularisation, holidays, and leave policies with accrual, carry-forward and approvals by reporting manager." },
  { title: "Payroll", text: "How salary is made and pay revisions with arrears, a monthly run that one person prepares and another approves, payslips, bank files, and one-time pay such as bonus and leave encashment." },
  { title: "Statutory", text: "Provident Fund, ESI, Professional Tax by state, Labour Welfare Fund and income-tax deduction worked out from rate tables you can see, with upload-ready files and a tax declaration with proofs." },
  { title: "Claims, loans and exits", text: "Expense claims, loans and advances recovered through payroll, resignation and no-dues check, and a full and final settlement that a second person approves." },
  { title: "Hiring and growth", text: "Openings with a public careers page, applications, interviews and offers; onboarding checklists; review cycles; promotion files; training records." },
];

const CARE: string[] = [
  "Salary, PAN and bank details are shown only to the people your roles allow, and every view and export is recorded in an access log.",
  "PAN and bank account numbers are stored encrypted; Aadhaar is never stored in full.",
  "Payroll needs two people: one prepares, a different one approves.",
  "Each organisation sees only its own data, with its own name, colour and logo on its sign-in page.",
];

export default async function Home() {
  const db = await createClient();
  const { data: claims } = await db.auth.getClaims();
  if (claims?.claims?.sub) redirect("/home");
  const plans = await loadPlans();
  const free = plans.length ? Math.max(...plans.map((p) => p.free_employees)) : 0;

  return (
    <div className="flex min-h-dvh flex-col">
      <header className="flex h-12 items-center bg-cx-bar px-4 text-white">
        <span className="text-[15px] font-semibold tracking-[-0.01em]">Eternity</span>
        <span className="ml-2 text-[15px] text-white/70">HR</span>
        <nav aria-label="Account" className="ml-auto flex items-center gap-4 text-[13px]">
          <Link href="/login" className="text-white/80 hover:text-white">Sign in</Link>
          <Link href="/signup" className="rounded-md bg-white px-3 py-1.5 font-medium text-cx-text hover:bg-cx-raised">Start free trial</Link>
        </nav>
      </header>

      <main className="flex-1">
        <section className="border-b border-cx-line bg-cx-card">
          <div className="mx-auto max-w-[960px] px-4 py-14 sm:py-20">
            <h1 className="max-w-[640px] text-[32px] font-semibold leading-[1.2] tracking-[-0.02em] text-cx-text sm:text-[40px]">
              People, attendance, leave and payroll in one place
            </h1>
            <p className="mt-4 max-w-[600px] text-[16px] leading-7 text-cx-text-2">
              Eternity HR is for schools, colleges, universities and businesses in India that want their staff records, time and pay
              kept together, with the statutory work done from the same data.
            </p>
            <div className="mt-7 flex flex-wrap items-center gap-3">
              <Link href="/signup" className={`${btnPrimary} !h-10 !px-5 !text-[14px]`}>Start free trial</Link>
              <Link href="/login" className={`${btnGhost} !h-10 !px-5 !text-[14px]`}>Sign in</Link>
            </div>
            <p className="mt-3 text-[13px] text-cx-muted">
              14 days with everything included{free ? `, and free for up to ${free} employees after that` : ""}. No card needed to start.
            </p>
          </div>
        </section>

        <section className="mx-auto max-w-[960px] px-4 py-12">
          <h2 className="text-[22px] font-semibold text-cx-text">What it covers</h2>
          <div className="mt-6 grid gap-4 sm:grid-cols-2">
            {AREAS.map((a) => (
              <div key={a.title} className="rounded-[10px] border border-cx-line bg-cx-card p-5">
                <h3 className="text-[16px] font-semibold text-cx-text">{a.title}</h3>
                <p className="mt-1.5 text-[14px] leading-6 text-cx-text-2">{a.text}</p>
              </div>
            ))}
          </div>
        </section>

        <section className="border-y border-cx-line bg-cx-card">
          <div className="mx-auto max-w-[960px] px-4 py-12">
            <h2 className="text-[22px] font-semibold text-cx-text">How your data is handled</h2>
            <ul className="mt-5 space-y-2.5 text-[14px] leading-6 text-cx-text-2">
              {CARE.map((c) => <li key={c} className="flex gap-3"><span aria-hidden className="mt-2.5 h-1 w-1 shrink-0 rounded-full bg-cx-text" /><span>{c}</span></li>)}
            </ul>
          </div>
        </section>

        <section id="plans" className="mx-auto max-w-[960px] px-4 py-12">
          <h2 className="text-[22px] font-semibold text-cx-text">Plans and prices</h2>
          {plans.length ? (
            <>
              <p className="mt-1.5 text-[14px] text-cx-muted">
                Priced per employee per month. Your first {free} employees are free on every plan.
              </p>
              <div className="mt-6 grid gap-4 sm:grid-cols-3">
                {plans.map((p) => (
                  <div key={p.code} className="flex flex-col rounded-[10px] border border-cx-line bg-cx-card p-5">
                    <h3 className="text-[16px] font-semibold text-cx-text">{p.name}</h3>
                    <p className="mt-2 text-[26px] font-semibold tabular-nums text-cx-text">
                      {rupees(p.price_paise)}<span className="ml-1 text-[13px] font-normal text-cx-muted">per employee per {p.period}</span>
                    </p>
                    <ul className="mt-3 space-y-1 text-[13.5px] text-cx-text-2">
                      {p.modules.map((m) => <li key={m}>{label(m)}</li>)}
                    </ul>
                  </div>
                ))}
              </div>
            </>
          ) : (
            <p className="mt-1.5 text-[14px] text-cx-muted">Plans and prices are shown when you start your free trial.</p>
          )}
          <div className="mt-7"><Link href="/signup" className={btnPrimary}>Start free trial</Link></div>
        </section>
      </main>

      <footer className="border-t border-cx-line bg-cx-card px-4 py-5 text-[13px] text-cx-muted">
        <div className="mx-auto flex max-w-[960px] flex-wrap items-center gap-x-5 gap-y-1">
          <span>Eternity HR</span>
          <Link href="/login" className={linkCls}>Sign in</Link>
          <Link href="/signup" className={linkCls}>Start free trial</Link>
        </div>
      </footer>
    </div>
  );
}
