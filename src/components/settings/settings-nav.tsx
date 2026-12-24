import Link from "@/components/ui/hover-link";
import { Icon } from "@/ui/kit";

export type SettingsItem = { href: string; label: string; group: string; help?: string };

// The Settings home: every section this person may open, by name, under plain groups. The group's name stands on the left.
export function SettingsIndex({ items }: { items: SettingsItem[] }) {
  const groups = [...new Set(items.map((i) => i.group))];
  return (
    <nav aria-label="Settings" className="grid gap-9">
      {groups.map((g) => (
        <section key={g} aria-label={g} className="@container grid gap-x-8 gap-y-3 lg:grid-cols-[160px_minmax(0,1fr)] min-[1341px]:grid-cols-[180px_minmax(0,1fr)]">
          <h2 className="t-h2 text-ink-900 lg:pt-[19px]">{g}</h2>
          <ul className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3 min-[1800px]:grid-cols-4">
            {items.filter((i) => i.group === g).map((i) => (
              <li key={i.href}>
                <Link prefetch={false} href={i.href} className="flex h-full min-h-[60px] items-center gap-3 rounded-[8px] bg-panel px-[18px] py-2.5 text-ink-900 transition-colors hover:bg-[var(--k-sec2)]">
                  <span className="min-w-0 flex-1 text-[14px] font-semibold leading-5">{i.label}{i.help && <span className="mt-0.5 block text-[12.5px] font-normal leading-[17px]">{i.help}</span>}</span>
                  <Icon name="caret-right" size={12} />
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </nav>
  );
}
