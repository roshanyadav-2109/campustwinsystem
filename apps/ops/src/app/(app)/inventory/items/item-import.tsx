"use client";
import { SheetImport, type SheetColumn } from "@/lib/library/sheet-import";
import { importItems } from "../actions";

const COLUMNS: SheetColumn[] = [
  { key: "name", head: "Item", aliases: ["name", "item name"], required: true, sample: "A4 paper" },
  { key: "category", head: "Category", sample: "Stationery" },
  { key: "unit", head: "Unit", sample: "ream" },
  { key: "code", head: "Code", aliases: ["item code", "sku"], sample: "ST-001" },
  { key: "min_stock", head: "Minimum", aliases: ["min", "min stock", "reorder level"], sample: "10" },
  { key: "reorder_qty", head: "Usual order", aliases: ["reorder qty", "order qty"], sample: "50" },
  { key: "opening", head: "Opening stock", aliases: ["stock", "opening"], sample: "25" },
];

export function ItemImport({ store }: { store: number }) {
  return <SheetImport columns={COLUMNS} template="store-items-template.csv" max={3000} send={(rows) => importItems(store, rows)} />;
}
