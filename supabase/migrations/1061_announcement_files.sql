-- 1061 Notices carry several files (owner, 25 Dec 2026): pictures, PDF, Word, Excel and PowerPoint, up to 10 on one
-- notice. The files are in our media store; the row keeps their address, kind, name and size. image_url stays for the
-- notices already posted. The existing row security of comms.announcement covers the new column; nothing is loosened.
-- Self-test (dry run, rolled back): supabase/tests/1061_selftest.sql
begin;

-- a check constraint cannot look inside a list by itself
create or replace function comms.announcement_files_ok(f jsonb) returns boolean
language sql immutable set search_path = '' as $$
  select case
    when jsonb_typeof(f) <> 'array' then false
    when jsonb_array_length(f) > 10 then false
    else not exists (
      select 1 from jsonb_array_elements(f) as x(v)
       where not coalesce(
             jsonb_typeof(v) = 'object'
         and jsonb_typeof(v -> 'url') = 'string' and v ->> 'url' like 'https://%'   -- shown as a link: never another scheme
         and v ->> 'kind' in ('image', 'pdf', 'word', 'excel', 'powerpoint')
         and jsonb_typeof(v -> 'name') = 'string' and char_length(v ->> 'name') <= 200
         and jsonb_typeof(v -> 'size') = 'number', false))
  end
$$;
grant execute on function comms.announcement_files_ok(jsonb) to anon, authenticated, service_role;

alter table comms.announcement add column if not exists files jsonb not null default '[]'::jsonb;
alter table comms.announcement drop constraint if exists announcement_files_shape;
alter table comms.announcement add constraint announcement_files_shape check (comms.announcement_files_ok(files));

-- the one picture of a notice is in our own media store since files left Cloudinary, but 0032 still allowed only
-- Cloudinary addresses, so every notice with a picture failed (found 25 Dec 2026). Old Cloudinary pictures stay valid.
alter table comms.announcement drop constraint if exists announcement_image_url_cloudinary;
alter table comms.announcement drop constraint if exists announcement_image_url_ours;
alter table comms.announcement add constraint announcement_image_url_ours check (
  image_url is null
  or image_url like 'https://res.cloudinary.com/%/image/upload/%'
  or image_url ~ '^https://(media|media-sbx|cdn)\.campustwin\.org/');

notify pgrst, 'reload schema';
commit;
