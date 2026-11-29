-- 0259 (part 1): a staff role for non-teaching staff (school nurse, clerks,
-- helpers) who get only the pages their ticks or positions open. Added on its
-- own because a new enum value can only be used once this is committed;
-- 0260_school_medical.sql uses it.
alter type public.staff_role add value if not exists 'support';
