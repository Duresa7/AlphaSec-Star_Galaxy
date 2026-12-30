-- Postgres leaves a large value out of the change it reports when an update did not write it.
-- Map tabs on the version before these migrations read that as an empty list and can save it over
-- the real one. The app sends a list only when someone changed it, and updates also come from
-- elsewhere: a faction that is deleted, an account that is deleted, or a statement run by hand. So
-- every update writes the list again. Assigning it to itself would keep the stored value, while adding nothing to it
-- makes the same list anew. Anything that is not a list is left as it is.
create function app_private.write_whole_list()
returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_table_name = 'custom_fleets' then
    if jsonb_typeof(new.composition) = 'array' then
      new.composition := new.composition || '[]'::jsonb;
    end if;
  elsif jsonb_typeof(new.planets) = 'array' then
    new.planets := new.planets || '[]'::jsonb;
  end if;
  return new;
end
$$;
revoke all on function app_private.write_whole_list() from public, anon, authenticated;
create trigger write_planet_list before update on public.custom_systems
  for each row execute function app_private.write_whole_list();
create trigger write_ship_list before update on public.custom_fleets
  for each row execute function app_private.write_whole_list();

-- Saving the year changes this row, and nobody may add it. Where it is missing, everybody sees 180.
insert into public.app_settings (key, value) values ('current_year', '180')
  on conflict (key) do nothing;
