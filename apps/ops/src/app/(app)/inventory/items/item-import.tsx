"use client";
import { SheetImport, type SheetColumn } from "@/lib/library/sheet-import";
import { importItems } from "../actions";

const COLUMNS: SheetColumn[] = [
  { key: "name", head: "Item", aliases: ["name", "item name"], required: true, max: 80, sample: "A4 paper" },
  { key: "category", head: "Category", max: 40, sample: "Stationery" },
  { key: "unit", head: "Unit", max: 20, sample: "ream" },
  { key: "code", head: "Code", aliases: ["item code", "sku"], max: 40, sample: "ST-001" },
  { key: "min_stock", head: "Minimum", aliases: ["min", "min stock", "reorder level"], ok: /^\d+(\.\d+)?$/, sample: "10" },
  { key: "reorder_qty", head: "Usual order", aliases: ["reorder qty", "order qty"], ok: /^\d+(\.\d+)?$/, sample: "50" },
  { key: "opening", head: "Opening stock", aliases: ["stock", "opening"], ok: /^\d+(\.\d+)?$/, sample: "25" },
];

export function ItemImport({ store }: { store: number }) {
  return <SheetImport kind="items" unit={store} columns={COLUMNS} template="store-items-template.csv" max={3000} send={(rows) => importItems(store, rows)} />;
}
