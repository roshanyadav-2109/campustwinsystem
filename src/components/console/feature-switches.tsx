import type { SoonModule } from "@/core/routes";
import { resetModules, setModuleState } from "@/app/console/actions";
import Link from "@/components/ui/hover-link";
import { Section, btnGhost } from "@/components/console/ui";

// Which features an institution has (owner, 27 Dec 2026: set from the console, each institution different).
// On: works. Coming soon: closed, but its menu line stays and opens a coming soon page. Nothing is ever hidden (28 Dec).
const FEATURES: { key: SoonModule; label: string; desc: string }[] = [
  { key: "fees", label: "Fees", desc: "Fee bills, online payment and receipts" },
  { key: "library", label: "Library", desc: "Catalogue, issues and returns" },
  { key: "homework", label: "Homework", desc: "Assignments and submissions" },
  { key: "hr", label: "Staff leave", desc: "Staff leave requests and approvals" },
  { key: "transport", label: "Transport", desc: "Routes, buses and live tracking" },
];
const STATES = [["on", "On"], ["soon", "Coming soon"]] as const;

export function FeatureSwitches({ id, kind, modules, overrides, locked = false }: {
  id: number; kind: "school" | "university"; modules: Record<string, boolean>; overrides: Record<string, boolean>;
  /** a campus follows its university */
  locked?: boolean;
}) {
  return (
    <Section title="Features" desc={locked ? "This campus follows its university. Change them on the university." : "What this institution uses now. The rest stays in the menu and says coming soon."} flush
      right={<span className="flex items-center gap-2"><Link href={`/console/features?${kind}=${id}`} className={btnGhost}>All features</Link>{!locked && Object.keys(overrides).some((k) => !k.startsWith("closed:")) ? (
        <form action={resetModules}><input type="hidden" name="id" value={id} /><input type="hidden" name="kind" value={kind} /><button className={btnGhost}>Reset to plan</button></form>
      ) : null}</span>}>
      <ul className="divide-y divide-cx-line">
        {FEATURES.map((f) => {
          const now = modules[f.key] ? "on" : "soon";
          return (
            <li key={f.key}>
              <form action={setModuleState} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3">
                <input type="hidden" name="id" value={id} /><input type="hidden" name="key" value={f.key} /><input type="hidden" name="kind" value={kind} />
                <div className="min-w-0">
                  <p className="text-[13.5px] font-medium text-cx-text">{f.label}</p>
                  <p className="text-[12px] text-cx-muted">{f.desc}</p>
                </div>
                <div role="group" aria-label={f.label} className="flex shrink-0 rounded-md border border-cx-line p-0.5">
                  {STATES.map(([v, label]) => (
                    <button key={v} name="state" value={v} disabled={locked} aria-pressed={now === v}
                      className={`h-7 rounded px-2.5 text-[12.5px] disabled:cursor-not-allowed ${now === v ? "bg-cx-text font-medium text-white" : "text-cx-text-2 enabled:hover:bg-black/5"}`}>{label}</button>
                  ))}
                </div>
              </form>
            </li>
          );
        })}
      </ul>
    </Section>
  );
}
