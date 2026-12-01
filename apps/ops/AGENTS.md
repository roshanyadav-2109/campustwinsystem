<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

## Eternity Operations: shared contract (package A)

- Data: CampusTwin's own tables (public schema) plus Ops tables. Migration 0314 = units and scope; its header is the contract
  (tables, `app.ops_head` / `app.ops_manages` / `app.ops_head_areas` / `app.my_ops_unit_ids` / `app.ops_in_unit` /
  `app.my_ops_units` / `app.ops_admin`, the RLS template, `app.ops_audit_attach`, `app.ops_audit_write`, `app.ops_main_unit`).
- Institution: `lib/supabase.ts` sends `x-campustwin-school` from the `ops_org` cookie; never call `use_membership`.
- Context: `getOpsCtx()` in `lib/context.ts` (+ `seesArea`, `writesArea`, `headsArea`, `unitsOf`, `unitsIn`, `requireArea`).
- Menu: add lines only in your own `lib/nav/<area>.ts` (already imported by `lib/nav/index.ts`).
- Pages: `src/app/(app)/<area>/**` (gets the shell). New tables not in `database.types.ts`: use `loose(ctx.db)`.
- Files: `lib/r2.ts` (`opsKey`, `keyBelongs`, sealed keys); `lib/r2-queue.ts`: `noteUpload` when handing out an upload link,
  then `fileUsed(key)` after the row is saved (else the file is deleted after 24 hours); `deleteOrQueue` to remove.
- Labels and area/kind types for client components: `lib/ops-labels.ts` (context.ts is server-only). UI kit: `components/ui.tsx`, `action-form.tsx`, `tabs.tsx`, `icons.tsx`.
- Shared files (A only): `lib/context.ts`, `lib/nav.ts`, `lib/nav/index.ts`, `lib/nav/types.ts`, `components/shell.tsx`,
  `src/proxy.ts`, `lib/database.types.ts`. Need a public path in the proxy? Ask A (`/api/gps` is already public).
- Moved tables are shared with CampusTwin (`src/`): a column change to hostel, transport, library, front desk, gate or
  inventory tables must be checked in both apps.
