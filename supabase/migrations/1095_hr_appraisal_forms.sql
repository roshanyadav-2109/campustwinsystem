-- 1095: Eternity HR appraisal forms. HR writes one form (teaching, results, research and so on, with weights) and gives it to a
-- cycle; everyone added to that cycle gets those items as goals. The person scores them, their head scores them, HR finalises.
-- Standard items cannot be changed or removed by the person or the head. Additive only.

create table if not exists hr.appraisal_form (
  id         bigint generated always as identity primary key,
  org_id     uuid not null references core.organisation(id) on delete cascade,
  name       text not null check (char_length(btrim(name)) between 1 and 100),
  created_at timestamptz not null default now(),
  unique (org_id, id),
  unique (org_id, name)
);

create table if not exists hr.appraisal_form_item (
  id      bigint generated always as identity primary key,
  org_id  uuid not null,
  form_id bigint not null,
  title   text not null check (char_length(btrim(title)) between 1 and 200),
  detail  text check (detail is null or char_length(detail) <= 1000),
  weight  numeric(5,2) not null check (weight between 0 and 100),
  sort    smallint not null default 0,
  foreign key (org_id, form_id) references hr.appraisal_form (org_id, id) on delete cascade
);
create index if not exists appraisal_form_item_form on hr.appraisal_form_item (form_id, sort);

alter table hr.review_cycle add column if not exists form_id bigint references hr.appraisal_form(id) on delete set null;
grant update (form_id) on hr.review_cycle to authenticated;
-- marks a goal that came from the form (no foreign key: the goal stays as it was if the form is edited later)
alter table hr.goal add column if not exists form_item_id bigint;

alter table hr.appraisal_form enable row level security;
alter table hr.appraisal_form_item enable row level security;
drop policy if exists device_block on hr.appraisal_form;
create policy device_block on hr.appraisal_form as restrictive for all to authenticated using ((select app.not_device())) with check ((select app.not_device()));
drop policy if exists device_block on hr.appraisal_form_item;
create policy device_block on hr.appraisal_form_item as restrictive for all to authenticated using ((select app.not_device())) with check ((select app.not_device()));
-- forms are HR's; other people only ever see the goals copied to them
drop policy if exists appraisal_form_read on hr.appraisal_form;
create policy appraisal_form_read on hr.appraisal_form for select to authenticated using (hr.can_edit_records(org_id));
drop policy if exists appraisal_form_item_read on hr.appraisal_form_item;
create policy appraisal_form_item_read on hr.appraisal_form_item for select to authenticated using (hr.can_edit_records(org_id));
revoke all on hr.appraisal_form, hr.appraisal_form_item from public, anon, authenticated;
grant select on hr.appraisal_form, hr.appraisal_form_item to authenticated;
grant all on hr.appraisal_form, hr.appraisal_form_item to service_role;
select hr.attach_write_guard('hr.appraisal_form'), hr.attach_write_guard('hr.appraisal_form_item');
select hr.attach_audit('hr.appraisal_form');
drop trigger if exists module_gate on hr.appraisal_form;
create trigger module_gate before insert on hr.appraisal_form for each row execute function hr.module_gate('appraisal');

-- p_items: [{"title": "...", "detail": "...", "weight": 30}]; replaces the form's items.
create or replace function hr.save_appraisal_form(p_org uuid, p_id bigint, p_name text, p_items jsonb) returns bigint
language plpgsql security definer set search_path = '' as $$
declare v_id bigint; v_sum numeric; v_n integer;
begin
  if not coalesce(hr.can_edit_records(p_org), false) then raise exception 'Only HR can set up an appraisal form'; end if;
  if nullif(btrim(p_name), '') is null then raise exception 'Give the form a name'; end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' then raise exception 'Add at least one item'; end if;
  select count(*), coalesce(sum((x ->> 'weight')::numeric), 0) into v_n, v_sum from jsonb_array_elements(p_items) x;
  if v_n < 1 or v_n > 20 then raise exception 'A form has 1 to 20 items'; end if;
  if v_sum > 100 then raise exception 'The weights cannot add up to more than 100'; end if;
  if exists (select 1 from jsonb_array_elements(p_items) x where nullif(btrim(x ->> 'title'), '') is null or (x ->> 'weight') is null
             or (x ->> 'weight')::numeric < 0 or (x ->> 'weight')::numeric > 100) then
    raise exception 'Every item needs a title and a weight from 0 to 100';
  end if;
  if exists (select 1 from hr.appraisal_form f where f.org_id = p_org and lower(f.name) = lower(btrim(p_name)) and f.id is distinct from p_id) then
    raise exception 'A form with this name already exists';
  end if;
  if p_id is null then
    insert into hr.appraisal_form (org_id, name) values (p_org, btrim(p_name)) returning id into v_id;
  else
    update hr.appraisal_form set name = btrim(p_name) where org_id = p_org and id = p_id returning id into v_id;
    if v_id is null then raise exception 'Form not found'; end if;
    delete from hr.appraisal_form_item where form_id = v_id;
  end if;
  insert into hr.appraisal_form_item (org_id, form_id, title, detail, weight, sort)
  select p_org, v_id, left(btrim(x.v ->> 'title'), 200), left(nullif(btrim(x.v ->> 'detail'), ''), 1000), (x.v ->> 'weight')::numeric, x.n::smallint
    from jsonb_array_elements(p_items) with ordinality x(v, n);
  return v_id;
end $$;

-- A person added to a cycle gets the form's items.
create or replace function hr._review_form_goals() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into hr.goal (org_id, cycle_id, employee_id, title, detail, weight, form_item_id)
  select new.org_id, new.cycle_id, new.employee_id, i.title, i.detail, i.weight, i.id
    from hr.review_cycle c join hr.appraisal_form_item i on i.form_id = c.form_id and i.org_id = c.org_id
   where c.id = new.cycle_id and c.org_id = new.org_id
   order by i.sort, i.id;
  return null;
end $$;
drop trigger if exists review_form_goals on hr.review;
create trigger review_form_goals after insert on hr.review for each row execute function hr._review_form_goals();

-- The form is chosen before people are added, and must belong to the same organisation.
create or replace function hr._cycle_form_check() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.form_id is not null and not exists (select 1 from hr.appraisal_form f where f.id = new.form_id and f.org_id = new.org_id) then
    raise exception 'Form not found';
  end if;
  if tg_op = 'UPDATE' and new.form_id is distinct from old.form_id and new.form_id is not null
     and exists (select 1 from hr.review r where r.cycle_id = new.id) then
    raise exception 'People are already in this cycle. A form can only be chosen before they are added.';
  end if;
  return new;
end $$;
drop trigger if exists cycle_form_check on hr.review_cycle;
create trigger cycle_form_check before insert or update of form_id on hr.review_cycle for each row execute function hr._cycle_form_check();

-- Standard items: only HR changes or removes them. The person still writes their own score and comment.
create or replace function hr._goal_form_lock() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if old.form_item_id is not null and auth.uid() is not null and not coalesce(hr.can_edit_records(old.org_id), false) then
    if tg_op = 'DELETE' then raise exception 'This item is part of the appraisal form. Only HR can remove it.'; end if;
    if (new.title, new.detail, new.target, new.weight, new.form_item_id) is distinct from (old.title, old.detail, old.target, old.weight, old.form_item_id) then
      raise exception 'This item is part of the appraisal form. Only HR can change it.';
    end if;
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end $$;
drop trigger if exists goal_form_lock on hr.goal;
create trigger goal_form_lock before update or delete on hr.goal for each row execute function hr._goal_form_lock();

revoke all on function hr.save_appraisal_form(uuid, bigint, text, jsonb), hr._review_form_goals(), hr._cycle_form_check(), hr._goal_form_lock() from public, anon;
grant execute on function hr.save_appraisal_form(uuid, bigint, text, jsonb) to authenticated, service_role;
notify pgrst, 'reload schema';
