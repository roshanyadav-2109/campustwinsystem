import type { Database as Generated } from "@/lib/database.types";

// Schema split: area tables moved out of public into their own schemas (ops, ...); public keeps compatibility views.
// The generated types still list those tables under public, so each moved area is typed as the public schema
// until the types are regenerated per schema. With this, `.schema("ops").from("<table>")` keeps full row types.
// Each area adds its own key here.
export type DatabaseWithAreas = Generated & { ops: Generated["public"] };
