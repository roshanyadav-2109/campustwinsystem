"use client";
import { useState } from "react";
import { receivedRows } from "@/app/(app)/office/import/actions";
import { receivedCsv } from "@/lib/columns";
import { downloadCsv } from "@/lib/download";
import { btnGhost } from "@/components/ui";

// A file as it came in: all its rows, or only the ones with a note (left out, or not fully taken) and why.
export function ReceivedButton({ file, notes }: { file: number; notes?: boolean }) {
  const [empty, setEmpty] = useState(false);
  async function go() {
    const r = await receivedRows(file);
    if (r.rows.length && (!notes || r.rows.some((x) => x.note))) downloadCsv(`${notes ? "rows-with-a-note" : "received"}-${file}.csv`, receivedCsv(r.headings, r.rows, notes));
    else setEmpty(true);
  }
  return <button type="button" onClick={go} className={btnGhost}>{empty ? "Nothing to download" : notes ? "Rows with a note" : "What we received"}</button>;
}
