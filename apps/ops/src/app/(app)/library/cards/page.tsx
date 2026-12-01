import { libScope, LIB_TABS } from "@/lib/library/data";
import { UnitSwitch, SectionTabs } from "@/lib/library/ui";
import { PageHeader, Section, Empty, inputBase, btnGhost } from "@/components/ui";
import { qrSvg, code128Svg } from "@/lib/qr";

export const metadata = { title: "Member cards" };

type Card = { kind: "student" | "staff"; id: number; name: string; code: string; detail: string | null };

// Library member cards to print: a QR and a barcode holding the admission number (students) or employee code (staff),
// which the issue desk and the door already read (0318 ops_lib_lookup). Search by name, number or class ("6-A").
export default async function Cards({ searchParams }: { searchParams: Promise<{ u?: string; q?: string }> }) {
  const sp = await searchParams;
  const s = await libScope(sp);
  if (!s.branch) return <><PageHeader title="Member cards" /><Section><Empty>No library branch is assigned to you yet.</Empty></Section></>;
  const q = (sp.q ?? "").slice(0, 60);
  const { data, error } = q ? await s.ldb.rpc("opsg_lib_member_cards", { p_branch: s.branch.id, p_q: q }) : { data: [], error: null };
  const cards = (data ?? []) as Card[];
  return (
    <>
      <div className="print:hidden">
        <PageHeader title="Member cards" sub="Find a class, a name or a number, then use the browser's Print. Cards hold the admission number or the employee code." />
        <UnitSwitch units={s.branches} current={s.branch.id} base="/library/cards" label="Branch" />
        <SectionTabs items={LIB_TABS} at="/library/cards" qs={s.qs} />
        <form className="mb-4 flex flex-wrap gap-2" action="/library/cards">
          <input type="hidden" name="u" value={s.branch.id} />
          <input name="q" defaultValue={q} placeholder="Class (6-A), name, admission number or employee code" aria-label="Find members" className={`${inputBase} w-80 max-w-full`} />
          <button className={btnGhost}>Find</button>
        </form>
        {error && <p role="alert" className="mb-3 text-[13px] text-cx-bad">Only this branch&apos;s staff print member cards.</p>}
        {q && !cards.length && !error && <Section><Empty>Nobody matches.</Empty></Section>}
      </div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 print:grid-cols-2">
        {cards.map((c) => (
          <div key={`${c.kind}${c.id}`} className="break-inside-avoid rounded-md border border-black bg-white p-3 text-black">
            <p className="text-[11px] uppercase tracking-wide">{s.ctx.school.shortName ?? s.ctx.school.name} · Library card</p>
            <div className="mt-1.5 flex items-center gap-3">
              <span className="shrink-0" dangerouslySetInnerHTML={{ __html: qrSvg(c.code, 84, "Library card code") }} />
              <div className="min-w-0">
                <p className="truncate text-[15px] font-semibold">{c.name}</p>
                <p className="text-[12.5px]">{c.kind === "student" ? `Adm. no ${c.code}` : `Staff ${c.code}`}{c.detail && c.kind === "student" ? ` · ${c.detail}` : ""}</p>
                <span dangerouslySetInnerHTML={{ __html: code128Svg(c.code, 30, 1.2) }} />
              </div>
            </div>
          </div>
        ))}
      </div>
    </>
  );
}
