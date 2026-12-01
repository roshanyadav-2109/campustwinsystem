"use client";
import { useState, useTransition } from "react";
import { inputCls, labelCls } from "@/components/ui";
import { findStudents } from "../actions";

// Type a name or admission number, pick the student; the chosen id goes into the form as "student".
export function StudentPick() {
  const [list, setList] = useState<{ id: number; name: string; detail: string }[]>([]);
  const [chosen, setChosen] = useState<{ id: number; name: string; detail: string } | null>(null);
  const [pending, start] = useTransition();
  return (
    <div className="relative">
      <label className={labelCls} htmlFor="stu-q">Student</label>
      <input type="hidden" name="student" value={chosen?.id ?? ""} />
      {chosen ? (
        <div className="flex items-center justify-between gap-2 rounded-md border border-cx-line-strong bg-cx-raised px-2.5 py-1.5 text-[13.5px]">
          <span><b className="font-medium text-cx-text">{chosen.name}</b> <span className="text-cx-muted">{chosen.detail}</span></span>
          <button type="button" className="text-[12.5px] text-cx-link" onClick={() => { setChosen(null); setList([]); }}>Change</button>
        </div>
      ) : (
        <input id="stu-q" autoComplete="off" placeholder="Name or admission number" className={inputCls}
          onChange={(e) => { const v = e.target.value; if (v.trim().length < 2) { setList([]); return; } start(async () => setList(await findStudents(v))); }} />
      )}
      {!chosen && list.length > 0 && (
        <ul className="absolute z-10 mt-1 w-full divide-y divide-cx-line rounded-md border border-cx-line bg-cx-card shadow-sm">
          {list.map((s) => (
            <li key={s.id}><button type="button" onClick={() => { setChosen(s); setList([]); }} className="w-full px-3 py-2 text-left text-[13.5px] hover:bg-cx-raised">
              <span className="font-medium text-cx-text">{s.name}</span> <span className="text-cx-muted">{s.detail}</span></button></li>
          ))}
        </ul>
      )}
      {pending && <p className="mt-1 text-[12px] text-cx-muted">Searching…</p>}
    </div>
  );
}
