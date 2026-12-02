-- Eternity Alumni, ease of use: copy a survey (wording, audience, questions) into a new draft, so a yearly survey
-- is not retyped. Dates and status are not copied: the copy is a draft with no dates. Same rule as survey_save:
-- only an office admin.

create or replace function alum.survey_copy(p_org uuid, p_id bigint)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare v_id bigint;
begin
  if not alum.has_role(p_org, 'office_admin') then raise exception 'Only the office can add surveys'; end if;
  insert into alum.survey (org_id, title, kind, description, audience, batch_year, chapter_id, anonymous)
  select s.org_id, left('Copy of ' || s.title, 160), s.kind, s.description, s.audience, s.batch_year, s.chapter_id, s.anonymous
    from alum.survey s where s.org_id = p_org and s.id = p_id
  returning id into v_id;
  if v_id is null then raise exception 'Survey not found'; end if;
  insert into alum.survey_question (org_id, survey_id, pos, type, text, options, required)
  select p_org, v_id, q.pos, q.type, q.text, q.options, q.required
    from alum.survey_question q where q.survey_id = p_id and q.org_id = p_org
   order by q.pos, q.id;
  return v_id;
end $$;

revoke all on function alum.survey_copy(uuid, bigint) from public, anon;
grant execute on function alum.survey_copy(uuid, bigint) to authenticated;
