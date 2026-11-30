-- 0326b: the Worker (service role) reads which organisation is the demo, to open it after a demo button.
begin;
grant select on fin.demo_site to service_role;
notify pgrst, 'reload schema';
commit;
