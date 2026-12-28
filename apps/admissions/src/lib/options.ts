import type { Option } from "@/components/picker";

// Choices with their pictures, for filters and forms.
type P = { user_id: string; name: string; photo?: string | null };
type S = { id: number; name: string; kind: string };
export const peopleOptions = (people: P[]): Option[] => people.map((p) => [p.user_id, p.name, { face: p.photo ?? null }]);
export const sourceOptions = (sources: S[]): Option[] => sources.map((s) => [String(s.id), s.name, { source: s.kind }]);
