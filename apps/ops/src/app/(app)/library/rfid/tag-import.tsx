"use client";
import { SheetImport, type SheetColumn } from "@/lib/library/sheet-import";
import { importTags } from "../actions";

const COLUMNS: SheetColumn[] = [
  { key: "accession", head: "Accession number", aliases: ["accession", "acc no", "accession no", "item"], required: true, sample: "B-00124" },
  { key: "tag", head: "RFID tag", aliases: ["tag", "epc", "uid", "rfid", "tag id"], sample: "E2801160600002086D2B9A1F" },
  { key: "barcode", head: "Barcode", aliases: ["bar code"], sample: "LIB0001241" },
  { key: "copy_no", head: "Copy number", aliases: ["copy", "copy no"], sample: "1" },
];

export function TagImport({ branch, disabled }: { branch: number; disabled?: boolean }) {
  return (
    <SheetImport kind="tags" unit={branch} columns={COLUMNS} template="library-tags-template.csv" max={5000} disabled={disabled}
      hint="One row per physical copy. A row with a copy number updates that copy; without one, a new copy is added to the title. Most RFID encoding software can save its list as CSV."
      send={(rows, fileName) => importTags(branch, rows, fileName)} />
  );
}
