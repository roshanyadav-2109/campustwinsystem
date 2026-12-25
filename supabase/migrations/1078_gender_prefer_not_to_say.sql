-- Gender is required for new students and staff (owner, 25 Dec 2026), so "Prefer not to say" must be storable.
-- Records that have no gender yet stay as they are; the forms ask for it the next time they are edited.
alter type public.gender_type add value if not exists 'undisclosed';

alter table public.staff drop constraint if exists staff_gender_check;
alter table public.staff add constraint staff_gender_check
  check (gender is null or gender in ('male', 'female', 'other', 'undisclosed'));
