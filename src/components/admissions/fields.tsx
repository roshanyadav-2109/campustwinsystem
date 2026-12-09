"use client";
// Astryx inputs (themed "campustwin") behind a small, string-in / string-out API, so the
// admissions forms keep their plain string state. Empty string means "nothing chosen".
import { TextInput } from "@astryxdesign/core/TextInput";
import { TextArea } from "@astryxdesign/core/TextArea";
import { DateInput, type DateInputProps } from "@astryxdesign/core/DateInput";
import { Selector } from "@astryxdesign/core/Selector";
import type { ReactNode } from "react";

type Iso = NonNullable<DateInputProps["value"]>;
const NONE = "__none";
// A field that is not marked optional is required: a red asterisk after its label (owner, 9 Dec).
// Astryx labels take plain text only, so the star comes from CSS (.ct-req, globals.css).
const Req = ({ on, children }: { on: boolean; children: ReactNode }) => (on ? <div className="ct-req">{children}</div> : <>{children}</>);

export function TextField({ label, value, onChange, max, type, inputMode, placeholder, optional, disabled, autoFocus, hidden }: {
  label: string; value: string; onChange: (v: string) => void; max?: number; type?: "text" | "email" | "tel";
  inputMode?: "text" | "numeric" | "decimal" | "tel" | "email"; placeholder?: string; optional?: boolean; disabled?: boolean; autoFocus?: boolean; hidden?: boolean;
}) {
  return (
    <Req on={!optional && !hidden}><TextInput label={label} isLabelHidden={hidden} value={value} type={type} inputMode={inputMode} placeholder={placeholder}
      isOptional={optional} isDisabled={disabled} hasAutoFocus={autoFocus}
      onChange={(v) => onChange(max ? v.slice(0, max) : v)} /></Req>
  );
}

export function NoteField({ label, value, onChange, max, rows = 2, placeholder, optional }: {
  label: string; value: string; onChange: (v: string) => void; max?: number; rows?: number; placeholder?: string; optional?: boolean;
}) {
  return <Req on={!optional}><TextArea label={label} value={value} rows={rows} placeholder={placeholder} isOptional={optional} maxLength={max} onChange={(v) => onChange(max ? v.slice(0, max) : v)} /></Req>;
}

export function DateField({ label, value, onChange, min, max, optional, disabled, hidden }: {
  label: string; value: string; onChange: (v: string) => void; min?: string; max?: string; optional?: boolean; disabled?: boolean; hidden?: boolean;
}) {
  return (
    <Req on={!optional && !hidden}><DateInput label={label} isLabelHidden={hidden} isOptional={optional} isDisabled={disabled} hasClear
      value={(value || undefined) as Iso | undefined} min={min as Iso | undefined} max={max as Iso | undefined}
      onChange={(d) => onChange(d ?? "")} /></Req>
  );
}

export function PickField({ label, value, onChange, options, none, placeholder, disabled, hidden }: {
  label: string; value: string; onChange: (v: string) => void; options: { value: string; label: string; disabled?: boolean }[];
  none?: string; placeholder?: string; disabled?: boolean; hidden?: boolean;
}) {
  const opts = none ? [{ value: NONE, label: none }, ...options] : options;
  return (
    <Req on={!none && !hidden}><Selector label={label} isLabelHidden={hidden} isDisabled={disabled} placeholder={placeholder ?? "Choose"}
      options={opts} value={value ? value : none ? NONE : undefined}
      onChange={(v) => onChange(v === NONE ? "" : v)} /></Req>
  );
}
