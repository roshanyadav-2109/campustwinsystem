import { Face } from "@/ui/parts";
import { Icon, type IconName } from "@/ui/icon";

// A person's details the way a phone shows a contact (owner, 26 Dec 2026: "like iOS / Huawei contact details", not a
// table): the picture large in the middle, the name and one line under it, round quick actions (call, message, email),
// then the details in rounded groups, each row a small grey label over its value.
export type ContactAction = { icon: IconName; label: string; href: string };
export type ContactRow = [label: string, value: React.ReactNode];

export function ContactCard({ name, photo, gender, sub, actions = [], groups }: {
  name: string; photo?: string | null; gender?: string | null; sub?: React.ReactNode;
  actions?: (ContactAction | null | false | undefined)[];
  groups: ContactRow[][];
}) {
  const acts = actions.filter(Boolean) as ContactAction[];
  const sets = groups.map((g) => g.filter(([, v]) => v != null && v !== "" && v !== false)).filter((g) => g.length);
  return (
    <div className="ct-contact">
      <div className="ct-contact-top">
        <Face name={name} photo={photo} gender={gender} official={false} size={96} />
        <h3>{name}</h3>
        {sub && <p>{sub}</p>}
      </div>
      {acts.length > 0 && (
        <div className="ct-contact-acts">
          {acts.map((a) => (
            <a key={a.label} href={a.href}><span aria-hidden><Icon name={a.icon} size={18} /></span>{a.label}</a>
          ))}
        </div>
      )}
      {sets.map((g, i) => (
        <dl key={i} className="ct-contact-group">
          {g.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
        </dl>
      ))}
    </div>
  );
}
