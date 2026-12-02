-- 0623 Certificates: migration certificate and provisional degree certificate kinds (higher ed), with their own number prefixes.
begin;
alter table public.certificate drop constraint certificate_kind_check;
alter table public.certificate add constraint certificate_kind_check check (kind in ('transfer', 'bonafide', 'character', 'migration', 'provisional_degree'));
CREATE OR REPLACE FUNCTION public.certificate_guard()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_prefix text; v_last int;
begin
  if tg_op = 'INSERT' then
    new.status := 'issued'; new.copies := 0; new.cancelled_at := null; new.cancel_reason := null; new.issued_at := now();
    if new.source = 'issued' then
      v_prefix := case new.kind when 'transfer' then 'TC' when 'bonafide' then 'BC' when 'migration' then 'MC' when 'provisional_degree' then 'PDC' else 'CC' end
                  || '/' || to_char(now() at time zone 'Asia/Kolkata', 'YYYY') || '/';
      perform pg_advisory_xact_lock(hashtextextended('certificate:' || new.school_id || ':' || v_prefix, 0));
      select coalesce(max(substr(c.number, length(v_prefix) + 1)::int), 0) into v_last
        from public.certificate c
       where c.school_id = new.school_id and c.number like v_prefix || '%'
         and substr(c.number, length(v_prefix) + 1) ~ '^[0-9]{1,9}$';
      new.number := v_prefix || lpad((v_last + 1)::text, 4, '0');
      new.issued_on := (now() at time zone 'Asia/Kolkata')::date;
    else
      if new.issued_on is null then raise exception 'Enter the date of issue'; end if;
      new.number := nullif(btrim(coalesce(new.number, '')), '');
    end if;
    return new;
  end if;
  if new.content is distinct from old.content or new.number is distinct from old.number or new.kind is distinct from old.kind
     or new.student_id is distinct from old.student_id or new.verify_token is distinct from old.verify_token or new.school_id is distinct from old.school_id
     or new.source is distinct from old.source or new.issued_on is distinct from old.issued_on then
    raise exception 'An issued certificate cannot be changed';
  end if;
  if new.file_key is distinct from old.file_key and old.file_key is not null then raise exception 'This certificate already has a file'; end if;
  if old.status = 'cancelled' and new.status = 'issued' then raise exception 'A cancelled certificate cannot be brought back'; end if;
  if new.status = 'cancelled' and old.status = 'issued' then new.cancelled_at := now(); end if;
  if new.copies < old.copies then raise exception 'Copies only go up'; end if;
  return new;
end $function$
;
commit;
notify pgrst, 'reload schema';
