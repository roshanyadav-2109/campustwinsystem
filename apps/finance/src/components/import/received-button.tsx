"use client";
import { useState } from "react";
import { receivedRows } from "@/app/(app)/import/keep-actions";
import { receivedCsv } from "@/lib/columns";
import { downloadCsv } from "@/lib/download";
import { btnGhost, btnQuiet } from "@/components/ui";

// The file as it came in. A Tally file is given back as it was; other files as their rows, with what was left out and why.
export function ReceivedButton({ file, small, leftOut }: { file: number; small?: boolean; leftOut?: boolean }) {
  const [note, setNote] = useState("");
  async function go() {
    const r = await receivedRows(file);
    if (r.body) {
      const url = URL.createObjectURL(new Blob([r.body], { type: "text/xml" }));
      const a = document.createElement("a"); a.href = url; a.download = r.name ?? "tally.xml"; a.click(); URL.revokeObjectURL(url);
    } else if (r.rows.length && (!leftOut || r.rows.some((x) => x.note))) {
      downloadCsv(`${leftOut ? "left-out" : "received"}-${file}.csv`, receivedCsv(r.headings, r.rows, leftOut));
    } else setNote("Nothing to download");
  }
  return <button type="button" onClick={go} className={small ? btnQuiet : btnGhost}>{note || (leftOut ? "What was left out" : "What we received")}</button>;
}
