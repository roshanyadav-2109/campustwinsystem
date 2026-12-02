-- 0654: team-scoped Desk visibility stays a choice for each organisation (off by default, also for new organisations),
-- so an agent added before being put in a team never finds an empty queue. The desk admin turns it on in Settings.
alter table desk.settings alter column team_scoped set default false;
notify pgrst, 'reload schema';
