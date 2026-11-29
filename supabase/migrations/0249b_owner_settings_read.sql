-- 0249b: the sign-in settings screen shows the edit controls only to whoever may change them (0249 owner rule).
do $$ begin
  execute replace(pg_get_functiondef('public.sign_in_settings_get()'::regprocedure),
    '''can_edit'', app.is_admin_scope() or app.is_head())', '''can_edit'', app.owns_settings())');
end $$;
