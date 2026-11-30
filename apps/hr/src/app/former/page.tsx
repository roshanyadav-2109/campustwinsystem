import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase";
import { loose } from "@/lib/loose";
import { requireStrong } from "@/lib/strong";
import { fmtDate } from "@/lib/format";
import { inr, monthLabel } from "@/lib/payroll";
import { btnGhost } from "@/components/ui";

export const metadata = { title: "My payslips after leaving" };
export const dynamic = "force-dynamic";

type Org = { org_id: string; org_name: string; employee_id: number; left_on: string | null };
type Slip = { payslip_id: number; month: string; gross: number; net: number; status: string };

// A person who has left keeps their payslips and the settlement statement, read only. This page does not use
// the organisation shell: after the last day the person is no longer an employee there.
export default async function Former() {
  const raw = await createClient();
  await requireStrong((await raw.auth.getClaims()).data?.claims);
  const db = loose(raw);
  const { data: orgs } = await db.rpc("former_orgs");
  const list = (orgs ?? []) as Org[];
  if (!list.length) redirect("/no-access");
  const slips = await Promise.all(list.map(async (o) => ({ o, s: ((await db.rpc("former_payslips", { p_org: o.org_id })).data ?? []) as Slip[], f: (await db.rpc("former_settlement", { p_org: o.org_id })).data as { net: number; status: string } | null })));
  return (
    <div className="flex min-h-dvh flex-col">
      <header className="flex h-12 items-center bg-cx-bar px-4 text-white">
        <span className="text-[15px] font-semibold">Eternity</span><span className="ml-2 text-[15px] text-white/70">HR</span>
        <form action="/auth/signout" method="post" className="ml-auto"><button className="text-[13px] text-white/80 hover:text-white">Sign out</button></form>
      </header>
      <main className="mx-auto mt-8 w-full max-w-[720px] space-y-8 px-4 pb-12">
        {slips.map(({ o, s, f }) => (
          <section key={o.org_id}>
            <h1 className="text-[20px] font-semibold text-cx-text">{o.org_name}</h1>
            <p className="mt-0.5 text-[13px] text-cx-muted">You left on {fmtDate(o.left_on)}. You can read your payslips and settlement here; nothing else is open.</p>
            <h2 className="mb-2 mt-5 text-[15px] font-semibold text-cx-text">Payslips</h2>
            {s.length ? (
              <ul className="divide-y divide-cx-line rounded-lg border border-cx-line bg-cx-card">
                {s.map((r) => (
                  <li key={r.payslip_id} className="flex items-center justify-between px-4 py-2.5 text-[13.5px]">
                    <span>{monthLabel(r.month)}</span><span className="tabular-nums text-cx-text-2">Net Rs {inr(r.net)}</span>
                    <Link href={`/former/payslip/${r.payslip_id}`} className="font-medium text-cx-link hover:underline">Open</Link>
                  </li>
                ))}
              </ul>
            ) : <p className="text-[13.5px] text-cx-muted">No payslips.</p>}
            {f && <p className="mt-5"><Link href={`/former/settlement/${o.org_id}`} className={btnGhost}>Final settlement statement (Rs {inr(f.net)})</Link></p>}
          </section>
        ))}
      </main>
    </div>
  );
}
