-- 1107: nobody approves a payment proof they sent themselves, or one of their own child (an accounts person can also be a parent).
do $$
declare d text := replace(pg_get_functiondef('app.fee_proof_claim(uuid,bigint,numeric)'::regprocedure), E'\r', ''); a text := 'if p.status <> ''waiting'' then raise exception ''This proof has already been checked''; end if;';
  b text := ' if p.submitted_by = auth.uid() or coalesce(app.owns_student(p.student_id), false) then raise exception ''Someone else must approve this: it is your own payment''; end if;';
begin
  if position(b in d) > 0 then return; end if;
  if (length(d) - length(replace(d, a, ''))) / length(a) <> 1 then raise exception 'anchor not found once'; end if;
  execute replace(d, a, a || b);
end $$;
notify pgrst, 'reload schema';
