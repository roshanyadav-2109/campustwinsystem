"use client";
import { useRef, useState } from "react";
import { namesFromText } from "@/lib/acx";
import { decodeTallyBytes } from "@/lib/tally/decode";
import { inputCls, labelCls } from "@/components/ui";

// Their ledger names for suggestions: typed or pasted, or read here from a file so only the names are sent.
export function NamesField({ targetName }: { targetName: string }) {
  const area = useRef<HTMLTextAreaElement>(null);
  const [note, setNote] = useState("");
  async function pick(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file || !area.current) return;
    const names = namesFromText(decodeTallyBytes(await file.arrayBuffer()));
    area.current.value = names.join("\n");
    setNote(names.length ? `${names.length} names read from ${file.name}. Save to keep them.` : `No ledger names found in ${file.name}.`);
    e.target.value = "";
  }
  return (
    <div className="space-y-3">
      <div>
        <label htmlFor="acx-file" className={labelCls}>Read from a file (optional)</label>
        <input id="acx-file" type="file" accept=".xml,.csv,.txt" onChange={pick} className="block text-[13px] text-cx-text-2" />
        <p className="mt-1 text-[12.5px] text-cx-muted">
          {targetName === "Zoho Books" ? "Zoho Books: export the Chart of Accounts as CSV (the Account Name column is read)." : "TallyPrime: export the List of Accounts, or any masters file, as XML (ledger names are read)."}
        </p>
        {note && <p className="mt-1 text-[12.5px] text-cx-text-2" role="status">{note}</p>}
      </div>
      <div>
        <label htmlFor="names" className={labelCls}>Ledger names, one a line</label>
        <textarea id="names" name="names" ref={area} required rows={6} className={inputCls} placeholder={"HDFC Bank\nFees Received\nSalary"} />
      </div>
    </div>
  );
}
