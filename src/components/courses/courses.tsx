// Course registration: what the student's and the desk's screens share.
export type PendingRow = { id: number; student: string; photo: string | null; gender: string | null; adm: string; course: string };
export type MyCourse = { id: number; group: string | null; seats: number | null; used: number; status: string | null; code: string; name: string; kind: string; credits: number; needs?: string | null;
  // 0470: timetable clashes, the place on the waiting list, and a registration waiting for its fee
  clash?: string | null; waitPlace?: number | null; pay?: { state: string; amount: number | null; due: string | null; paid: boolean } | null };
