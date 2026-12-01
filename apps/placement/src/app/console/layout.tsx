import { requireOperator } from "@/lib/operator";
import { PageHeader } from "@/components/ui";
import { Tabs } from "@/components/tabs";

// Eternity's own team: every Placement customer, trials, plans, invoices and payments.
export const dynamic = "force-dynamic";

export default async function ConsoleLayout({ children }: { children: React.ReactNode }) {
  await requireOperator();
  return (
    <div className="min-h-dvh">
      <header className="flex h-12 items-center gap-2 bg-cx-bar px-4 text-white">
        <a href="/home" className="text-[15px] font-semibold">Eternity</a><span className="text-[15px] text-white/70">Placement console</span>
        <form action="/auth/signout" method="post" className="ml-auto"><button className="text-[13px] text-white/80 hover:text-white">Sign out</button></form>
      </header>
      <main className="mx-auto w-full max-w-[1280px] px-4 pb-12 pt-5 sm:px-6">
      <PageHeader title="Eternity console" sub="Placement customers, trials, plans and invoices" />
      <Tabs items={[{ href: "/console", label: "Customers", exact: true }, { href: "/console/invoices", label: "Invoices" }]} />
      {children}
      </main>
    </div>
  );
}
