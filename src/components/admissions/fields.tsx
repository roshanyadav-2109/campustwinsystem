"use client";
// Astryx inputs (themed "campustwin") behind a small, string-in / string-out API, so the
// admissions forms keep their plain string state. Empty string means "nothing chosen".
import { TextInput } from "@astryxdesign/core/TextInput";
import { TextArea } from "@astryxdesign/core/TextArea";
import { DateInput, type DateInputProps } from "@astryxdesign/core/DateInput";
import { Selector } from "@astryxdesign/core/Selector";

type Iso = NonNullable<DateInputProps["value"]>;
const NONE = "__none";
// A field that is not marked optional is required: show the asterisk (owner, 9 Dec).
const star = (label: string, optional?: boolean, hidden?: boolean) => (optional || hidden ? label : `${label} *`);

export function TextField({ label, value, onChange, max, type, inputMode, placeholder, optional, disabled, autoFocus, hidden }: {
  label: string; value: string; onChange: (v: string) => void; max?: number; type?: "text" | "email" | "tel";
  inputMode?: "text" | "numeric" | "decimal" | "tel" | "email"; placeholder?: string; optional?: boolean; disabled?: boolean; autoFocus?: boolean; hidden?: boolean;
}) {
  return (
    <TextInput label={star(label, optional, hidden)} isLabelHidden={hidden} value={value} type={type} inputMode={inputMode} placeholder={placeholder}
      isOptional={optional} isDisabled={disabled} hasAutoFocus={autoFocus}
      onChange={(v) => onChange(max ? v.slice(0, max) : v)} />
  );
}

export function NoteField({ label, value, onChange, max, rows = 2, placeholder, optional }: {
  label: string; value: string; onChange: (v: string) => void; max?: number; rows?: number; placeholder?: string; optional?: boolean;
}) {
  return <TextArea label={star(label, optional)} value={value} rows={rows} placeholder={placeholder} isOptional={optional} maxLength={max} onChange={(v) => onChange(max ? v.slice(0, max) : v)} />;
}

export function DateField({ label, value, onChange, min, max, optional, disabled, hidden }: {
  label: string; value: string; onChange: (v: string) => void; min?: string; max?: string; optional?: boolean; disabled?: boolean; hidden?: boolean;
}) {
  return (
    <DateInput label={star(label, optional, hidden)} isLabelHidden={hidden} isOptional={optional} isDisabled={disabled} hasClear
      value={(value || undefined) as Iso | undefined} min={min as Iso | undefined} max={max as Iso | undefined}
      onChange={(d) => onChange(d ?? "")} />
  );
}

export function PickField({ label, value, onChange, options, none, placeholder, disabled, hidden }: {
  label: string; value: string; onChange: (v: string) => void; options: { value: string; label: string; disabled?: boolean }[];
  none?: string; placeholder?: string; disabled?: boolean; hidden?: boolean;
}) {
  const opts = none ? [{ value: NONE, label: none }, ...options] : options;
  return (
    <Selector label={star(label, !!none, hidden)} isLabelHidden={hidden} isDisabled={disabled} placeholder={placeholder ?? "Choose"}
      options={opts} value={value ? value : none ? NONE : undefined}
      onChange={(v) => onChange(v === NONE ? "" : v)} />
  );
}
