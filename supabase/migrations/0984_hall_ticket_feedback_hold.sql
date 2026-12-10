-- Course feedback before the hall ticket (owner, 10 Dec). When the institution turned the rule on (acad.cfb_setting.hall_ticket_rule, 0982)
-- and the student still owes feedback in an open end-semester window (public.cfb_hall_ticket_hold, 0982), prepare_admit_cards holds the card
-- like the fee and attendance holds: withheld, no verify token, reason "Give your course feedback to download the hall ticket".
-- Rule off, or nothing owed: nothing changes. The live function body is patched in place (it was rewritten by 0698 and 0866), and the
-- migration stops if any of the three spots it edits is not found exactly once.
do $m$
declare v_def text; v_new text; v_a text; v_b text; v_c text; v_d text;
begin
  v_def := pg_get_functiondef('public.prepare_admit_cards(bigint, bigint, bigint)'::regprocedure);
  if position('cfb_hall_ticket_hold' in v_def) > 0 then return; end if; -- already patched
  v_new := v_def;
  -- 1. a feedback column in the base select
  v_a := 'where t.student_id = st.id and not t.whole) bar';
  if length(v_new) - length(replace(v_new, v_a, '')) <> length(v_a) then raise exception 'prepare_admit_cards: bar column not found once'; end if;
  v_new := replace(v_new, v_a, v_a || ', public.cfb_hall_ticket_hold(st.id) fb');
  -- 2. withheld, token and barred list: three places use the same test
  v_b := 'not b.reg or b.bal > 0 or b.short is not null';
  if (length(v_new) - length(replace(v_new, v_b, ''))) <> 3 * length(v_b) then raise exception 'prepare_admit_cards: hold test not found three times'; end if;
  v_new := replace(v_new, v_b, v_b || ' or b.fb is not null');
  -- 3. the reason, after the attendance one and before fees
  v_c := 'when b.bal > 0 then (case when app.is_office()';
  if length(v_new) - length(replace(v_new, v_c, '')) <> length(v_c) then raise exception 'prepare_admit_cards: fee reason not found once'; end if;
  v_new := replace(v_new, v_c, 'when b.fb is not null then ''Give your course feedback to download the hall ticket'' ' || v_c);
  execute v_new;
end $m$;

revoke all on function public.prepare_admit_cards(bigint, bigint, bigint) from public, anon;
grant execute on function public.prepare_admit_cards(bigint, bigint, bigint) to authenticated, service_role;
notify pgrst, 'reload schema';
