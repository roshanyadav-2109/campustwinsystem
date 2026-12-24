"use client";
// A student's or parent's search of the catalogue or the e-library: one line to type in, and the filters under it. A filter works as soon as it is changed;
// every search is a page address that can be shared. Staff keep SearchForm in opac.tsx.
import Form from "next/form";
import { useRef } from "react";
import { Btn, Input, Select } from "@/ui/parts";
import { Checkbox } from "@/ui/kit";

export type SearchChoice = { name: string; label: string; value: string; options: { value: string; label: string }[] };

export function BookSearch({ action, child, q, words, choices, available }: {
  action: string; child: number | null; q: string; words: string; choices: SearchChoice[]; /** undefined: this list has no "Available now" */ available?: boolean;
}) {
  const form = useRef<HTMLFormElement>(null);
  const go = () => form.current?.requestSubmit();
  return (
    <Form ref={form} action={action} className="mb-6 space-y-3">
      {child ? <input type="hidden" name="child" value={child} /> : null}
      <div className="flex max-w-[720px] gap-2">
        <div className="min-w-0 flex-1"><Input type="search" name="q" defaultValue={q} maxLength={120} aria-label={words} placeholder={words} className="h-10" /></div>
        <Btn type="submit" kind="primary" icon="magnifying-glass" className="h-10">Search</Btn>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {choices.map((c) => (
          <Select key={c.name} name={c.name} defaultValue={c.value} aria-label={c.label} className="h-9 w-44" onChange={go}>
            {c.options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </Select>
        ))}
        {available !== undefined && <Checkbox name="avail" value="1" defaultChecked={available} label="Available now" onChange={go} />}
      </div>
    </Form>
  );
}
