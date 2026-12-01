"use client";
import { SheetImport, type SheetColumn } from "@/lib/library/sheet-import";
import { importBooks } from "../actions";

const COLUMNS: SheetColumn[] = [
  { key: "accession", head: "Accession number", aliases: ["accession", "acc no", "accession no"], required: true, sample: "B-00124" },
  { key: "title", head: "Title", required: true, sample: "Wings of Fire" },
  { key: "author", head: "Author", required: true, sample: "A. P. J. Abdul Kalam" },
  { key: "category", head: "Category", sample: "Biography" },
  { key: "publisher", head: "Publisher", sample: "Universities Press" },
  { key: "isbn", head: "ISBN", sample: "9788173711466" },
  { key: "language", head: "Language", sample: "English" },
  { key: "shelf", head: "Shelf", sample: "B-2" },
  { key: "copies", head: "Copies", sample: "3" },
];

export function BookImport({ branch }: { branch: number }) {
  return <SheetImport columns={COLUMNS} template="library-books-template.csv" max={2000} send={(rows) => importBooks(branch, rows)} />;
}
