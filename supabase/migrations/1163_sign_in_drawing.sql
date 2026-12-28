-- 1163: the drawing at the bottom of an institution's sign-in screens (owner, 28 Dec 2026): uploaded in the console beside the
-- logo. A campus without its own shows its university's; none at all: the built-in school drawing.
alter table public.school add column if not exists login_art_url text;
alter table public.university add column if not exists login_art_url text;
comment on column public.school.login_art_url is 'Drawing shown at the bottom of the sign-in screens';
comment on column public.university.login_art_url is 'Drawing shown at the bottom of the sign-in screens of its campuses';
notify pgrst, 'reload schema';
