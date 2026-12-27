"use client";
import { EXTRA, OUT, type Field, type Sheet } from "@/lib/columns";
import { inputCls } from "@/components/ui";

// Every column of the file, each with where it goes.
export function ColumnMatch({ fields, sheet, targets, onChange }: { fields: Field[]; sheet: Sheet; targets: string[]; onChange: (t: string[]) => void }) {
  return (
    <div className="grid gap-x-4 gap-y-3 sm:grid-cols-2 lg:grid-cols-3">
      {sheet.headings.map((h, i) => {
        const example = sheet.data.find((r) => r.cells[i])?.cells[i] ?? "";
        return (
          <div key={i} className="min-w-0">
            <label htmlFor={`col-${i}`} className="block truncate text-[13px] font-medium text-cx-text">{h}</label>
            <p className="mb-1 truncate text-[12px] text-cx-muted">{example || " "}</p>
            <select id={`col-${i}`} value={targets[i]} className={inputCls}
              onChange={(e) => onChange(targets.map((t, n) => (n === i ? e.target.value : t === e.target.value && t !== EXTRA && t !== OUT ? EXTRA : t)))}>
              <option value={EXTRA}>Keep as it is</option>
              <option value={OUT}>Leave out</option>
              {fields.map((f) => <option key={f.key} value={f.key}>{f.label}{f.required ? " *" : ""}</option>)}
            </select>
          </div>
        );
      })}
    </div>
  );
}
