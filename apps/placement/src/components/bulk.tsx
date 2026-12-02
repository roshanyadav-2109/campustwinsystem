"use client";
import { btnGhost } from "@/components/ui";

// Small helpers for lists where one action covers many rows. They only change boxes and menus in the same form; nothing is saved
// until the form's own button is pressed.

/** A header box that ticks or clears every enabled checkbox called `name` in the same form. */
export function SelectAll({ name, label = "Select all" }: { name: string; label?: string }) {
  return (
    <input type="checkbox" aria-label={label} title={label} className="h-4 w-4 align-middle"
      onChange={(e) => {
        const form = e.currentTarget.form;
        if (!form) return;
        for (const el of Array.from(form.querySelectorAll<HTMLInputElement>(`input[type=checkbox][name="${name}"]`))) if (!el.disabled) el.checked = e.currentTarget.checked;
      }} />
  );
}

/** A button that sets every menu whose name starts with `prefix` and is still blank to `value` (for example every result to Cleared). */
export function FillBlank({ prefix, value, children }: { prefix: string; value: string; children: React.ReactNode }) {
  return (
    <button type="button" className={btnGhost}
      onClick={(e) => {
        const form = e.currentTarget.form;
        if (!form) return;
        for (const el of Array.from(form.querySelectorAll<HTMLSelectElement>(`select[name^="${prefix}"]`))) if (!el.value && !el.disabled) el.value = value;
      }}>{children}</button>
  );
}
