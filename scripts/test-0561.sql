-- Self-test for 0561 (link_def / link_setting / link_on). Rolled-back dry run; raises on failure.
do $$
declare o_hr uuid; o_fin uuid; o_other uuid; v_acc uuid; v_other uuid; v_failed boolean := false;
begin
  perform core.link_register('qa_hr_finance', 'hr', 'finance', 'QA HR to Finance', 'test only', '{"x": 1}'::jsonb);
  begin
    perform core.link_register('qa_hr_finance', 'hr', 'desk', 'QA wrong pair');
  exception when others then v_failed := true;
  end;
  if not v_failed then raise exception 'FAIL: a link key was re-registered between other products'; end if;

  -- account with HR only
  insert into core.organisation (name, kind) values ('QA Link HR', 'school') returning id into o_hr;
  insert into core.subscription (org_id, product_code, status) values (o_hr, 'hr', 'trial');
  v_acc := core.account_of_org(o_hr);
  if core.link_on(v_acc, 'qa_hr_finance') then raise exception 'FAIL: on with no setting'; end if;
  insert into core.link_setting (account_id, link_key, enabled) values (v_acc, 'qa_hr_finance', true);
  if core.link_on(v_acc, 'qa_hr_finance') then raise exception 'FAIL: on with only one product subscribed'; end if;

  -- Finance arrives as a second org in the same account
  insert into core.organisation (name, kind, account_id) values ('QA Link Fin', 'school', v_acc) returning id into o_fin;
  insert into core.subscription (org_id, product_code, status) values (o_fin, 'finance', 'active');
  if not core.link_on(v_acc, 'qa_hr_finance') then raise exception 'FAIL: off with both subscribed and enabled'; end if;
  if not core.link_on_org(o_hr, 'qa_hr_finance') or not core.link_on_org(o_fin, 'qa_hr_finance') then raise exception 'FAIL: link_on_org'; end if;
  if (core.link_settings(v_acc, 'qa_hr_finance') ->> 'x') <> '1' then raise exception 'FAIL: default settings'; end if;

  -- switched off -> off
  update core.link_setting set enabled = false where account_id = v_acc and link_key = 'qa_hr_finance';
  if core.link_on(v_acc, 'qa_hr_finance') then raise exception 'FAIL: on while switched off'; end if;
  update core.link_setting set enabled = true where account_id = v_acc and link_key = 'qa_hr_finance';
  -- a paused or cancelled product -> off
  update core.subscription set status = 'paused' where org_id = o_fin;
  if core.link_on(v_acc, 'qa_hr_finance') then raise exception 'FAIL: on while Finance paused'; end if;
  update core.subscription set status = 'active' where org_id = o_fin;
  -- a suspended org or closed account -> off
  update core.organisation set status = 'suspended' where id = o_hr;
  if core.link_on(v_acc, 'qa_hr_finance') then raise exception 'FAIL: on while HR org suspended'; end if;
  update core.organisation set status = 'active' where id = o_hr;
  update core.institution_account set status = 'closed' where id = v_acc;
  if core.link_on(v_acc, 'qa_hr_finance') then raise exception 'FAIL: on while account closed'; end if;
  update core.institution_account set status = 'active' where id = v_acc;
  if not core.link_on(v_acc, 'qa_hr_finance') then raise exception 'FAIL: not back on'; end if;

  -- isolation: another account with both products but no setting stays off
  insert into core.organisation (name, kind) values ('QA Link Other', 'school') returning id into o_other;
  insert into core.subscription (org_id, product_code, status) values (o_other, 'hr', 'active'), (o_other, 'finance', 'active');
  v_other := core.account_of_org(o_other);
  if v_other = v_acc then raise exception 'FAIL: accounts not separate'; end if;
  if core.link_on(v_other, 'qa_hr_finance') then raise exception 'FAIL: link leaked to another account'; end if;
  if core.link_on(null, 'qa_hr_finance') or core.link_on(v_acc, 'qa_no_such_link') then raise exception 'FAIL: null/unknown not off'; end if;
  raise notice 'test-0561 OK';
end $$;
