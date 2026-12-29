// Main admin of the institution (0883, 0992): the same card in HR, Desk, Operations and Finance (copied as is into each app).
// The main admin and the co-admins decide account-wide settings (campus and group links, web address, official email domains).
// Only the main admin hands over, adds or removes co-admins; everyone else sees the list read-only.
import { Section, Empty, inputCls, labelCls, btnGhost } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { handOverMainAdmin, addCoAdmin, removeCoAdmin } from "@/lib/group-actions";

type Person = { id: string; name: string; email: string | null };
type Notice = { title: string; body: string; at: string };
export type MainAdminData = { main: Person | null; co_admins: Person[]; me_main: boolean; me_admin?: boolean; candidates: Person[]; notices?: Notice[] };

export function MainAdmin({ data, base }: { data: MainAdminData | null; base: string }) {
  if (!data) return <Section><Empty>Only admins can see who runs this institution&apos;s account.</Empty></Section>;
  const others = data.candidates.filter((p) => p.id !== data.main?.id);
  return (
    <div className="space-y-4">
      {(data.notices ?? []).length > 0 && (
        <Section title="Notices" desc="Changes to the institution's admins.">
          <ul className="space-y-2 text-[13.5px]">
            {data.notices!.map((n, i) => (
              <li key={i}><span className="font-medium text-cx-text">{n.title}</span><span className="block text-cx-muted">{n.body}</span></li>
            ))}
          </ul>
        </Section>
      )}
      <Section title="Institution admins" desc="The main admin and the co-admins decide settings that cover every product, such as campus links, the web address and official email domains. Only the main admin adds or removes co-admins, hands over, or closes the institution.">
        <dl className="grid gap-3 text-[13.5px] sm:grid-cols-2">
          <div><dt className="text-[12.5px] text-cx-muted">Main admin</dt><dd className="text-cx-text">{data.main ? data.main.name : "Not set"}</dd></div>
        </dl>
        <h3 className="mt-4 text-[12.5px] text-cx-muted">Co-admins</h3>
        {data.co_admins.length ? (
          <ul className="mt-1 divide-y divide-cx-line text-[13.5px]">
            {data.co_admins.map((p) => (
              <li key={p.id} className="flex items-center justify-between gap-3 py-2">
                <span className="text-cx-text">{p.name}{p.email && p.email !== p.name ? <span className="text-cx-muted"> ({p.email})</span> : null}</span>
                {data.me_main && (
                  <ActionForm action={removeCoAdmin} className="shrink-0">
                    <input type="hidden" name="back" value={base} />
                    <input type="hidden" name="user" value={p.id} />
                    <Submit className={btnGhost} pending="Removing">Remove</Submit>
                  </ActionForm>
                )}
              </li>
            ))}
          </ul>
        ) : <p className="mt-1 text-[13.5px] text-cx-text">None</p>}
      </Section>
      {data.me_main && (
        <div className="grid items-start gap-4 lg:grid-cols-2">
          <Section title="Add a co-admin" desc="Same powers as you, except adding co-admins, handing over and closing the institution. They need an owner or admin login here, with the institution's own email address.">
            <ActionForm action={addCoAdmin} className="space-y-3">
              <input type="hidden" name="back" value={base} />
              <div><label htmlFor="ma-co" className={labelCls}>Email <span aria-hidden="true">*</span></label>
                <input id="ma-co" name="email" type="email" required className={inputCls} placeholder="name@institution.edu" /></div>
              <Submit className={btnGhost} pending="Adding">Add</Submit>
            </ActionForm>
          </Section>
          <Section title="Give to someone else" desc="The new main admin takes over at once. You stay an admin of your organisations.">
            {others.length ? (
              <ActionForm action={handOverMainAdmin} className="space-y-3">
                <input type="hidden" name="back" value={base} />
                <div><label htmlFor="ma-to" className={labelCls}>New main admin <span aria-hidden="true">*</span></label>
                  <select id="ma-to" name="user" required defaultValue="" className={inputCls}>
                    <option value="" disabled>Choose</option>
                    {others.map((p) => <option key={p.id} value={p.id}>{p.name}{p.email && p.email !== p.name ? ` (${p.email})` : ""}</option>)}
                  </select></div>
                <Submit className={btnGhost} pending="Saving">Give to someone else</Submit>
              </ActionForm>
            ) : <p className="text-[13px] text-cx-muted">No other owner or admin login in this institution yet.</p>}
          </Section>
        </div>
      )}
    </div>
  );
}
