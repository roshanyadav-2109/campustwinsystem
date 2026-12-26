"use client";
// A search of the catalogue or the e-library: one line to type in, and all its filters on one line under it. A filter works as soon as it is changed;
// every search is a page address that can be shared.
import Form from "next/form";
import { useRef, useState } from "react";
import { flushSync } from "react-dom";
import { Btn, Filter, Input } from "@/ui/parts";
import { Checkbox } from "@/ui/kit";

export type SearchChoice = { name: string; label: string; value: string; options: { value: string; label: string }[] };

export function BookSearch({ action, child, q, words, choices, available }: {
  action: string; child: number | null; q: string; words: string; choices: SearchChoice[]; /** undefined: this list has no "Available now" */ available?: boolean;
}) {
  const form = useRef<HTMLFormElement>(null);
  const go = () => form.current?.requestSubmit();
  const [picked, setPicked] = useState<Record<string, string>>(() => Object.fromEntries(choices.map((c) => [c.name, c.value])));
  // the hidden field must hold the new choice before the form goes
  const pick = (name: string, v: string) => { flushSync(() => setPicked((p) => ({ ...p, [name]: v }))); go(); };
  return (
    <Form ref={form} action={action} className="mb-6 space-y-3">
      {child ? <input type="hidden" name="child" value={child} /> : null}
      <div className="flex max-w-[720px] gap-2">
        <div className="min-w-0 flex-1"><Input type="search" name="q" defaultValue={q} maxLength={120} aria-label={words} placeholder={words} className="h-10" /></div>
        <Btn type="submit" kind="primary" icon="magnifying-glass" className="h-10">Search</Btn>
      </div>
      <div className="flex flex-wrap items-center gap-x-2 gap-y-2">
        {choices.map((c) => (
          <span key={c.name} className="contents">
            <input type="hidden" name={c.name} value={picked[c.name] ?? ""} />
            <Filter label={c.label} options={c.options} value={picked[c.name] ?? ""} changed={(picked[c.name] ?? "") !== c.options[0].value} onChange={(v) => pick(c.name, v)} />
          </span>
        ))}
        {available !== undefined && <Checkbox name="avail" value="1" defaultChecked={available} label="Available now" onChange={go} />}
      </div>
    </Form>
  );
}
