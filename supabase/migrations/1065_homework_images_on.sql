-- 1065: photos can be attached to homework by default. Files are in our own storage now (0998), so the reason for
-- leaving pictures off is gone. A school that never chose (no "image" in its saved rules) follows this default; a school
-- whose saved rules say otherwise is left as it chose.
create or replace function app.file_kind_defaults() returns jsonb
language sql immutable set search_path = '' as $$
  select '{"pdf":{"on":true,"mb":25},"word":{"on":true,"mb":25},"excel":{"on":true,"mb":25},"powerpoint":{"on":true,"mb":25},
           "text":{"on":true,"mb":5},"image":{"on":true,"mb":10},"video":{"on":false,"mb":200},
           "audio":{"on":false,"mb":50},"zip":{"on":false,"mb":50}}'::jsonb;
$$;
