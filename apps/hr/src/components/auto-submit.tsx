"use client";
import { useEffect, useRef } from "react";
import { useFormStatus } from "react-dom";

// Put inside a form: the form is sent as soon as a field in it changes, so there is no separate
// Save or Open button to press. A date sends only once it is a whole, real date.
export function AutoSubmit({ status }: { status?: boolean }) {
  const ref = useRef<HTMLSpanElement>(null);
  const { pending } = useFormStatus();
  useEffect(() => {
    const form = ref.current?.closest("form");
    if (!form) return;
    const on = (e: Event) => {
      const t = e.target as HTMLInputElement;
      if (t.type === "date" && !/^(19|20)\d{2}-\d{2}-\d{2}$/.test(t.value)) return;
      form.requestSubmit();
    };
    form.addEventListener("change", on);
    return () => form.removeEventListener("change", on);
  }, []);
  // `status`: say "Saving…" while the change is being saved (there is no button to show it).
  return <span ref={ref} aria-live="polite" className="text-[12.5px] text-cx-muted">{status && pending ? "Saving…" : ""}</span>;
}

// "Select all" for checkboxes that belong to the form with this id (rows can sit outside it).
export function SelectAll({ form, label }: { form: string; label: string }) {
  return (
    <label className="inline-flex cursor-pointer items-center gap-2 text-[13px] text-cx-text-2">
      <input
        type="checkbox"
        className="h-4 w-4 accent-cx-text"
        onChange={(e) => {
          const on = e.currentTarget.checked;
          document.querySelectorAll<HTMLInputElement>(`input[type=checkbox][form="${form}"]`).forEach((c) => { c.checked = on; });
        }}
      />
      {label}
    </label>
  );
}

// "Saving…" next to buttons that cannot use <Submit> (several buttons with their own value).
export function PendingNote({ label }: { label: string }) {
  const { pending } = useFormStatus();
  return <span aria-live="polite" className="text-[12.5px] text-cx-muted">{pending ? `${label}…` : ""}</span>;
}

// Puts the cursor in a field once the page shows (a server-rendered autoFocus does nothing).
export function FocusOn({ id }: { id: string }) {
  useEffect(() => { document.getElementById(id)?.focus({ preventScroll: true }); }, [id]);
  return null;
}
