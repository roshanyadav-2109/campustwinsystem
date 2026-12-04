// Small set-based reads for report charts (migration 0822). Each is one database call that returns a few dozen
// rows at most; row security keeps the reader to their own institution. A missing function or an error gives an
// empty answer, so a chart shows its calm empty line instead of breaking the page.
import { cache } from "react";
import { createClient } from "@/lib/supabase/server";

type Rpc = (fn: string, args: Record<string, unknown>) => PromiseLike<{ data: unknown; error: unknown }>;
async function rpc<T>(fn: string, args: Record<string, unknown>): Promise<T[]> {
  const supabase = await createClient();
  const { data, error } = await (supabase.rpc as unknown as Rpc)(fn, args);
  if (error || !data) return [];
  return (Array.isArray(data) ? data : [data]) as T[];
}

export type AttDay = { date: string; present: number; total: number; pct: number };
// Present share for each of the last `days` days that have whole-day attendance (the latest earlier year when
// this one has none yet). `yearId` is the year the days came from.
export const getAttendanceDaily = cache(async (yearId: number, days = 30): Promise<{ yearId: number | null; days: AttDay[] }> => {
  const rows = await rpc<{ academic_year_id: number; on_date: string; present: number; total: number }>("attendance_daily", { p_year: yearId, p_days: days });
  return {
    yearId: rows[0] ? Number(rows[0].academic_year_id) : null,
    days: rows.map((r) => {
      const present = Number(r.present), total = Number(r.total);
      return { date: r.on_date, present, total, pct: total ? Math.round((present / total) * 1000) / 10 : 0 };
    }),
  };
});

export type ClassGender = { id: number; name: string; level: number; girls: number; boys: number; other: number };
export const getClassGender = cache(async (yearId: number): Promise<ClassGender[]> => {
  const rows = await rpc<{ class_id: number; class_name: string; class_level: number; girls: number; boys: number; other: number }>("class_gender", { p_year: yearId });
  return rows.map((r) => ({ id: Number(r.class_id), name: r.class_name, level: Number(r.class_level), girls: Number(r.girls), boys: Number(r.boys), other: Number(r.other) }));
});

export type SectionGender = ClassGender & { classId: number };
export const getSectionGender = cache(async (yearId: number): Promise<SectionGender[]> => {
  const rows = await rpc<{ section_id: number; section_name: string; class_id: number; class_level: number; girls: number; boys: number; other: number }>("section_gender", { p_year: yearId });
  return rows.map((r) => ({ id: Number(r.section_id), name: r.section_name, classId: Number(r.class_id), level: Number(r.class_level), girls: Number(r.girls), boys: Number(r.boys), other: Number(r.other) }));
});

export type FeeYear = { billed: number; collected: number; due: number; overdue: number };
export const getFeeYear = cache(async (yearId: number): Promise<FeeYear> => {
  const [r] = await rpc<{ billed: number; collected: number; due: number; overdue: number }>("fee_year_totals", { p_year: yearId });
  return { billed: Number(r?.billed ?? 0), collected: Number(r?.collected ?? 0), due: Number(r?.due ?? 0), overdue: Number(r?.overdue ?? 0) };
});

// "26 Feb" for chart axes (dates are plain calendar days).
export const dayLabel = (iso: string) => new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", timeZone: "UTC" }).format(new Date(`${iso}T00:00:00Z`));
