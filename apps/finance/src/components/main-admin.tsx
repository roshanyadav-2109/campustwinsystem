// Main admin of the institution (0883): the same card in HR, Desk, Operations and Finance (copied as is into each app).
// The main admin decides account-wide settings (campus and group links); the backup admin can approve too.
// Only the main admin hands over or sets the backup, choosing from the institution's owner and admin logins.
import { Section, Empty, inputCls, labelCls, btnGhost } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { handOverMainAdmin, setBackupAdmin } from "@/lib/group-actions";

type Person = { id: string; name: string; email: string | null };
export type MainAdminData = { main: Person | null; backup: Person | null; me_main: boolean; candidates: Person[] };

export function MainAdmin({ data, base }: { data: MainAdminData | null; base: string }) {
  if (!data) return <Section><Empty>Only admins can see who runs this institution&apos;s account.</Empty></Section>;
  const others = data.candidates.filter((p) => p.id !== data.main?.id);
  return (
    <div className="space-y-4">
      <Section title="Institution admins" desc="The main admin decides settings that cover every product, such as campus links. The backup admin can approve too.">
        <dl className="grid gap-3 text-[13.5px] sm:grid-cols-2">
          <div><dt className="text-[12.5px] text-cx-muted">Main admin</dt><dd className="text-cx-text">{data.main ? data.main.name : "Not set"}</dd></div>
          <div><dt className="text-[12.5px] text-cx-muted">Backup admin</dt><dd className="text-cx-text">{data.backup ? data.backup.name : "None"}</dd></div>
        </dl>
      </Section>
      {data.me_main && (
        <div className="grid items-start gap-4 lg:grid-cols-2">
          <Section title="Hand over" desc="The new main admin takes over at once. You stay an admin of your organisations.">
            {others.length ? (
              <ActionForm action={handOverMainAdmin} className="space-y-3">
                <input type="hidden" name="back" value={base} />
                <div><label htmlFor="ma-to" className={labelCls}>New main admin</label>
                  <select id="ma-to" name="user" required defaultValue="" className={inputCls}>
                    <option value="" disabled>Choose</option>
                    {others.map((p) => <option key={p.id} value={p.id}>{p.name}{p.email && p.email !== p.name ? ` (${p.email})` : ""}</option>)}
                  </select></div>
                <Submit className={btnGhost} pending="Saving">Hand over</Submit>
              </ActionForm>
            ) : <p className="text-[13px] text-cx-muted">No other owner or admin login in this institution yet.</p>}
          </Section>
          <Section title="Backup admin" desc="Can approve campus and group links when you are away.">
            <ActionForm action={setBackupAdmin} className="space-y-3">
              <input type="hidden" name="back" value={base} />
              <div><label htmlFor="ma-backup" className={labelCls}>Backup admin</label>
                <select id="ma-backup" name="user" defaultValue={data.backup?.id ?? ""} className={inputCls}>
                  <option value="">None</option>
                  {others.map((p) => <option key={p.id} value={p.id}>{p.name}{p.email && p.email !== p.name ? ` (${p.email})` : ""}</option>)}
                </select></div>
              <Submit className={btnGhost} pending="Saving">Save backup</Submit>
            </ActionForm>
          </Section>
        </div>
      )}
    </div>
  );
}
