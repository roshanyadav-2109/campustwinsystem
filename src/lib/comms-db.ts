/* eslint-disable @typescript-eslint/no-explicit-any */
// The comms schema (announcements, feedback, forms, notifications and their settings) moved out of public.
// The generated database types do not know it yet, so callers write `untyped(db).schema("comms").from(...)`.
// Row security still decides everything; this only relaxes compile-time types.
export const untyped = (db: unknown) => db as { schema(s: string): { from(table: string): any } };
