-- 0323: hr._dir_admin is an internal helper (not used by row policies or the app); close it to signed-in callers.
revoke execute on function hr._dir_admin(uuid) from authenticated, public, anon;
