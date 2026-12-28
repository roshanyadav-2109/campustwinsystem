"use client";
import { SheetImport, type SheetColumn } from "@/lib/library/sheet-import";
import { importBooks } from "../actions";

const COLUMNS: SheetColumn[] = [
  { key: "accession", head: "Accession number", aliases: ["accession", "acc no", "accession no"], max: 40, required: true, sample: "B-00124" },
  { key: "title", head: "Title", required: true, max: 200, sample: "Wings of Fire" },
  { key: "author", head: "Author", required: true, max: 120, sample: "A. P. J. Abdul Kalam" },
  { key: "category", head: "Category", max: 60, sample: "Biography" },
  { key: "publisher", head: "Publisher", max: 120, sample: "Universities Press" },
  { key: "isbn", head: "ISBN", max: 20, whole: /^[0-9Xx -]+$/, sample: "9788173711466" },
  { key: "language", head: "Language", max: 40, sample: "English" },
  { key: "shelf", head: "Shelf", max: 40, sample: "B-2" },
  { key: "copies", head: "Copies", sample: "3" },
  { key: "subject", head: "Subject", max: 120, sample: "Science" },
  { key: "rack", head: "Rack", max: 40, sample: "R4" },
  { key: "publication_year", head: "Year", aliases: ["publication year", "year of publication"], ok: /^(1\d{3}|2[01]\d\d|2200)$/, sample: "1999" },
  { key: "material_type", head: "Material type", aliases: ["type"], lower: true, ok: /^(book|reference|journal|thesis|audio_visual|other)$/, sample: "book" },
  { key: "summary", head: "Summary", aliases: ["description"], max: 600, sample: "" },
];

export function BookImport({ branch }: { branch: number }) {
  return <SheetImport kind="books" unit={branch} columns={COLUMNS} template="library-books-template.csv" max={2000} send={(rows) => importBooks(branch, rows)} />;
}
