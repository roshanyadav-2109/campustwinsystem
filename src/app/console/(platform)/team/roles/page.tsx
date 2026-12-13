import { requirePerm } from "@/lib/support";
import { team } from "@/lib/console-team";
import { MATRIX } from "@/lib/console-roles";
import { ZoneHeader } from "@/components/console/table";
import { Section } from "@/components/console/ui";

export const metadata = { title: "Roles" };

// What each role may do (1001), worked out from the database's own permission list, so this page and the checks never differ.
export default async function RolesPage() {
  const u = await requirePerm("team.view");
  const roles = (await team(u.email)).roles ?? [];
  const sets = roles.map((r) => new Set(r.perms));
  return (
    <div className="space-y-4">
      <ZoneHeader title="Roles" sub="Fixed roles. A person can have several; they get everything each of their roles allows." />
      <Section flush>
        <div className="overflow-x-auto">
          <table className="w-full text-[13px]">
            <thead className="border-b border-cx-line bg-cx-raised/60">
              <tr>
                <th className="h-10 whitespace-nowrap px-3 pl-5 text-left font-medium text-cx-text-2">Section</th>
                {roles.map((r) => <th key={r.code} className="h-10 whitespace-nowrap px-3 text-left font-medium text-cx-text-2">{r.label}</th>)}
              </tr>
            </thead>
            <tbody className="divide-y divide-cx-line">
              {MATRIX.map((row) => (
                <tr key={row.section}>
                  <td className="h-10 whitespace-nowrap px-3 pl-5 text-cx-text">{row.section}</td>
                  {sets.map((p, i) => <td key={roles[i].code} className="h-10 whitespace-nowrap px-3 text-cx-text-2">{row.cell(p) || <span className="text-cx-faint">No</span>}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Section>
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
        {roles.map((r) => (
          <Section key={r.code} title={r.label}><p className="text-[13px] leading-5 text-cx-text-2">{r.about}</p></Section>
        ))}
      </div>
    </div>
  );
}
