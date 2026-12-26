"use client";
// Students at each campus, with ticks under the graph to count only female or male students.
import { useState } from "react";
import { Columns } from "@/ui/parts";
import { BlockTicks } from "@/ui/block-ticks";

export function CampusStudents({ campuses }: { campuses: { key: string; label: string; all: number; female: number; male: number }[] }) {
  const [ticks, setTicks] = useState<string[]>([]);
  const count = (c: (typeof campuses)[number]) => (ticks.length ? (ticks.includes("female") ? c.female : 0) + (ticks.includes("male") ? c.male : 0) : c.all);
  const split = campuses.some((c) => c.female > 0) && campuses.some((c) => c.male > 0);
  return (
    <>
      <Columns label="Students" height={150} values empty="No students here" items={campuses.map((c) => ({ key: c.key, label: c.label, value: count(c) }))} />
      {split && <BlockTicks label="Gender" options={[{ key: "female", label: "Female" }, { key: "male", label: "Male" }]} value={ticks} onChange={setTicks} />}
    </>
  );
}
