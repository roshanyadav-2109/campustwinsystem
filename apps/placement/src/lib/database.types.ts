/* eslint-disable @typescript-eslint/no-explicit-any */
// Loose schema types for Eternity Placement. The plc schema is built by five packages in parallel, so nothing is generated:
// every table and function is reached through these open shapes (or lib/loose.ts). Row security decides everything at run time.
export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[];

type OpenSchema = {
  Tables: Record<string, { Row: Record<string, any>; Insert: Record<string, any>; Update: Record<string, any>; Relationships: [] }>;
  Views: Record<string, { Row: Record<string, any>; Relationships: [] }>;
  Functions: Record<string, { Args: Record<string, any>; Returns: any }>;
  Enums: Record<string, never>;
  CompositeTypes: Record<string, never>;
};

export type Database = {
  __InternalSupabase: { PostgrestVersion: "14.18" };
  plc: OpenSchema;
  core: OpenSchema;
};
