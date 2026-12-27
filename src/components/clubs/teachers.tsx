"use client";
import { Fld, IconBtn, Select } from "@/ui/parts";
import type { Named } from "./types";

/** Teachers in charge: the chosen ones, and one list to add from. */
export function Teachers({ all, chosen, set }: { all: Named[]; chosen: number[]; set: (ids: number[]) => void }) {
  return (
    <div className="flex flex-col gap-2">
      <Fld label="Teacher in charge" htmlFor="cl-teacher">
        <Select id="cl-teacher" value="" onChange={(e) => { const id = Number(e.target.value); if (id) set([...chosen, id]); }}>
          <option value="">{chosen.length ? "Add another" : "Choose"}</option>
          {all.filter((s) => !chosen.includes(s.id)).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
        </Select>
      </Fld>
      {chosen.map((id) => { const name = all.find((s) => s.id === id)?.name ?? "Left the institution"; return (
        <p key={id} className="flex min-h-11 items-center gap-2"><span className="flex-1">{name}</span><IconBtn icon="trash" label={`Remove ${name}`} onClick={() => set(chosen.filter((x) => x !== id))} /></p>
      ); })}
    </div>
  );
}
