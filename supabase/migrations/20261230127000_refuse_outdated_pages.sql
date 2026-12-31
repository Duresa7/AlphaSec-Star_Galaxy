-- A page that was opened before this update saves whole planets and fleets without checking that they
-- are still as it saw them, so it would write over what someone else has saved since. Pages that do
-- check say so in a header with every change. A change from any other page is refused, and that page
-- keeps it as unsaved.
--
-- This only keeps outdated pages from doing harm. Who may change the map is decided by the policies.
-- It is for people on the site alone: SQL run by hand, restores and the function that deletes an
-- account do not come as `authenticated` through the API.
create or replace function app_private.refuse_outdated_pages()
returns trigger language plpgsql set search_path = '' as $$
declare
  headers text := nullif(current_setting('request.headers', true), '');
begin
  if headers is not null
    and current_setting('role', true) = 'authenticated'
    and coalesce(headers::jsonb->>'x-client-info', '') !~ 'galaxy-map/[0-9]'
  then
    raise exception 'This page is out of date. Reload it to change the map.';
  end if;
  return null;
end
$$;
revoke all on function app_private.refuse_outdated_pages() from public, anon, authenticated;

create or replace trigger refuse_outdated_pages before insert or update or delete
  on public.custom_systems for each statement execute function app_private.refuse_outdated_pages();
create or replace trigger refuse_outdated_pages before insert or update or delete
  on public.custom_fleets for each statement execute function app_private.refuse_outdated_pages();
create or replace trigger refuse_outdated_pages before insert or update or delete
  on public.custom_factions for each statement execute function app_private.refuse_outdated_pages();
create or replace trigger refuse_outdated_pages before insert or update or delete
  on public.app_settings for each statement execute function app_private.refuse_outdated_pages();
