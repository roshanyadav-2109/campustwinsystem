-- 1066: a class's stage is the institution's own word ("Primary", "Pre-school"), no longer a fixed list of four. The four
-- old values stay as they are and the screens show them as before.
alter table public.class alter column stage type text using stage::text;
alter table public.class drop constraint if exists class_stage_check;
alter table public.class add constraint class_stage_check check (char_length(btrim(stage)) between 1 and 40);
