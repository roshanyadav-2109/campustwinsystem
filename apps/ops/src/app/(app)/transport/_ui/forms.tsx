"use client";
import { ActionForm, Submit, type ActionResult } from "@/components/action-form";
import { btnGhost, btnQuiet } from "@/components/ui";

type Action = (prev: ActionResult, form: FormData) => Promise<ActionResult>;

// One-button form (remove, revoke, move) with hidden fields and an optional confirmation.
export function Btn({ action, fields, label, confirm, quiet }: { action: Action; fields: Record<string, string | number>; label: string; confirm?: string; quiet?: boolean }) {
  return (
    <ActionForm action={action} className="inline">
      {Object.entries(fields).map(([k, v]) => <input key={k} type="hidden" name={k} value={String(v)} />)}
      <span onClickCapture={(e) => { if (confirm && !window.confirm(confirm)) { e.preventDefault(); e.stopPropagation(); } }}>
        <Submit className={quiet ? btnQuiet : btnGhost}>{label}</Submit>
      </span>
    </ActionForm>
  );
}
