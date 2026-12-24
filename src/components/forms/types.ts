import type { FKind } from "@/app/dashboard/forms/actions";

type OpenQ = { id: number; kind: FKind; prompt: string; hint: string | null; options: string[]; config: { min?: number; max?: number; low?: string; high?: string; rows?: string[] }; required: boolean; section_title: string | null; section_note: string | null };
/** A form as the person who fills it opens it. */
export type OpenForm = { id: number; title: string; description: string | null; anonymous: boolean; editable: boolean; open: boolean; not_yet?: boolean; preview?: boolean; opens_at?: string; done_message: string | null; mine: Record<string, unknown> | null; questions: OpenQ[];
  children?: { id: number; name: string; answered: boolean }[] | null; child?: number | null };
