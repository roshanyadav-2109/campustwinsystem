import { ActionForm, Submit } from "@/components/action-form";
import type { ActionResult } from "@/components/action-form";

export type CampusChoice = { id: number; name: string };
export type CampusInfo = { campuses: CampusChoice[]; grants: { user_id: string; role: string; campuses: number[] }[]; mine: number[] | null };

// Which campuses a role covers (0891). Shown only when the organisation serves two or more campuses. None ticked = every campus.
export function CampusLimit({ action, user, role, choices, chosen, canEdit }: {
  action: (prev: ActionResult, f: FormData) => Promise<ActionResult>;
  user: string; role: string; choices: CampusChoice[]; chosen: number[]; canEdit: boolean;
}) {
  const label = chosen.length ? choices.filter((c) => chosen.includes(c.id)).map((c) => c.name).join(", ") || "Some campuses" : "All campuses";
  if (!canEdit) return <span className="block text-[12.5px] text-cx-muted">{label}</span>;
  return (
    <details className="mt-0.5">
      <summary className="cursor-pointer text-[12.5px] text-cx-muted hover:text-cx-text">{label}</summary>
      <ActionForm action={action} className="mt-2 space-y-1.5">
        <input type="hidden" name="user" value={user} />
        <input type="hidden" name="role" value={role} />
        {choices.map((c) => (
          <label key={c.id} className="flex items-center gap-2 text-[13px] text-cx-text">
            <input type="checkbox" name="campus" value={c.id} defaultChecked={chosen.includes(c.id)} />
            {c.name}
          </label>
        ))}
        <p className="text-[12px] text-cx-muted">Leave all unticked for every campus.</p>
        <Submit className="text-[13px] font-medium text-cx-text underline-offset-2 hover:underline disabled:opacity-50" pending="Saving">Save campuses</Submit>
      </ActionForm>
    </details>
  );
}

/** The campuses a grant covers, from role_campus_info. */
export function grantCampuses(info: CampusInfo | null, user: string, role: string): number[] {
  return info?.grants.find((g) => g.user_id === user && g.role === role)?.campuses ?? [];
}
