-- The checks below need every built-in faction to have a row. Existing rows,
-- including renamed or recoloured ones, are left as they are.
insert into public.custom_factions (id, label, marker_color, bar_color, sort_order, is_builtin)
values
  ('galactic_republic', 'Galactic Republic', '#FFD700', '#C8AA6E', 0, true),
  ('sith_empire',       'Sith Empire',       '#DC143C', '#DC143C', 1, true),
  ('hutt_cartel',       'Hutt Cartel',       '#8B9A46', '#8B9A46', 2, true),
  ('neutral',           'Neutral',           '#808080', '#808080', 3, true),
  ('contested',         'Contested',         '#FF8C00', '#FF8C00', 4, true)
on conflict (id) do nothing;

-- A stale client must not be able to bypass the reassignment transaction.
revoke delete on public.custom_factions from public, anon, authenticated;

create function app_private.planet_faction_ids(planets jsonb)
returns setof text language sql immutable set search_path = '' as $$
  with items as (
    select value as planet from jsonb_array_elements(
      case when jsonb_typeof(planets) = 'array' then planets else '[]'::jsonb end)
  )
  select planet->>'faction' from items
  union
  select jsonb_object_keys(case when jsonb_typeof(planet->'factionControl') = 'object'
    then planet->'factionControl' else '{}'::jsonb end) from items
$$;

-- Lock newly referenced factions like a foreign key. Concurrent assignments
-- either precede the transfer or fail. Leave unrelated legacy IDs alone.
--
-- An upsert runs this as an insert first, even for a row that exists. What the stored row already
-- names passes there, or one legacy ID would refuse the whole batch. The lock keeps that row until
-- the upsert reaches it, where this runs again as an update against its latest version.
create function app_private.check_map_factions()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  stored_faction text;
  stored_planets jsonb;
  refs text[];
  ref text;
begin
  if tg_table_name = 'custom_fleets' then
    if tg_op = 'UPDATE' then
      stored_faction := old.faction;
    else
      select faction into stored_faction from public.custom_fleets
        where id = new.id for key share;
    end if;
    if new.faction = stored_faction then return new; end if;
    refs := array[new.faction];
  else
    if tg_op = 'UPDATE' then
      stored_planets := old.planets;
    else
      select planets into stored_planets from public.custom_systems
        where id = new.id for key share;
    end if;
    refs := array(
      select app_private.planet_faction_ids(new.planets)
      except select app_private.planet_faction_ids(stored_planets)
    );
  end if;
  foreach ref in array refs loop
    if ref is null then continue; end if;
    perform 1 from public.custom_factions where id = ref for key share;
    if not found then raise exception 'Faction no longer exists: %', ref; end if;
  end loop;
  return new;
end
$$;
revoke all on function app_private.check_map_factions() from public, anon, authenticated;
create trigger check_system_factions before insert or update of planets on public.custom_systems
  for each row execute function app_private.check_map_factions();
create trigger check_fleet_faction before insert or update of faction on public.custom_fleets
  for each row execute function app_private.check_map_factions();

-- What a faction holds of a planet, as the map counts it: anything but a number above zero is none.
-- A number written as text counts if it is a plain one. The map reads the same, and no more.
create or replace function app_private.share_of(planet jsonb, faction text)
returns numeric language sql immutable set search_path = '' as $$
  select case
    when planet->'factionControl'->>faction ~ E'^[ \\t\\n\\r]*[+]?([0-9]+[.]?[0-9]*|[.][0-9]+)[ \\t\\n\\r]*$'
      then trim(planet->'factionControl'->>faction, E' \t\n\r')::numeric
    else 0 end
$$;
revoke all on function app_private.share_of(jsonb, text) from public, anon, authenticated;

-- Who controls a planet as it is stored. The map shows one without an owner as Neutral.
create or replace function app_private.owner_of(planet jsonb)
returns text language sql immutable set search_path = '' as $$
  select case when jsonb_typeof(planet->'faction') in ('string', 'number')
    then coalesce(nullif(planet->>'faction', ''), 'neutral') else 'neutral' end
$$;
revoke all on function app_private.owner_of(jsonb) from public, anon, authenticated;

-- Who controls a planet once its shares changed, by the same rule as on the map: the one faction
-- that holds more than every other. It stays as it is on a tie for the most, and while whoever
-- controls it holds no share. Then only an admin's own choice changes that.
create or replace function app_private.controller_of(planet jsonb)
returns text language sql immutable set search_path = '' as $$
  with shares as (
    select faction, app_private.share_of(planet, faction) as share
    from jsonb_object_keys(case when jsonb_typeof(planet->'factionControl') = 'object'
      then planet->'factionControl' else '{}'::jsonb end) as faction
  ), most as (
    select faction from shares where share = (select max(share) from shares)
  )
  select case
    when app_private.share_of(planet, app_private.owner_of(planet)) > 0
      and (select count(*) from most) = 1
      then (select faction from most)
    else app_private.owner_of(planet) end
$$;
revoke all on function app_private.controller_of(jsonb) from public, anon, authenticated;

-- A planet after a faction is gone. What it held goes to Neutral, and so does its control, which
-- then follows the shares. Nothing else about the planet changes.
create or replace function app_private.without_faction(planet jsonb, p_id text)
returns jsonb language plpgsql immutable set search_path = '' as $$
declare
  share numeric := app_private.share_of(planet, p_id);
begin
  if jsonb_typeof(planet) <> 'object' then return planet; end if;
  if jsonb_typeof(planet->'factionControl') = 'object' and planet->'factionControl' ? p_id then
    planet := jsonb_set(planet, '{factionControl}', (planet->'factionControl') - p_id
      || case when share > 0
        then jsonb_build_object('neutral', app_private.share_of(planet, 'neutral') + share)
        else '{}'::jsonb end);
  end if;
  if app_private.owner_of(planet) = p_id then
    planet := planet || '{"faction":"neutral"}'::jsonb;
  elsif share = 0 then
    return planet;
  end if;
  if app_private.controller_of(planet) <> app_private.owner_of(planet) then
    planet := planet || jsonb_build_object('faction', app_private.controller_of(planet));
  end if;
  return planet;
end
$$;
revoke all on function app_private.without_faction(jsonb, text) from public, anon, authenticated;

create function app_private.delete_faction_and_reassign(p_id text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  systems jsonb;
  fleets jsonb;
begin
  if coalesce(app_private.current_user_role(), '') not in ('admin', 'bossman') then
    raise exception 'Admin required';
  end if;
  delete from public.custom_factions where id = p_id and not is_builtin;
  if not found then raise exception 'Faction unavailable or built in'; end if;

  with changed as (
    update public.custom_systems s set planets = (
      select jsonb_agg(app_private.without_faction(planet, p_id) order by ord)
      from jsonb_array_elements(s.planets) with ordinality as p(planet, ord)
    )
    where p_id in (select app_private.planet_faction_ids(s.planets))
    returning s.*
  ) select coalesce(jsonb_agg(changed), '[]'::jsonb) into systems from changed;

  with changed as (
    update public.custom_fleets set faction = 'neutral' where faction = p_id returning *
  ) select coalesce(jsonb_agg(changed), '[]'::jsonb) into fleets from changed;
  return jsonb_build_object('systems', systems, 'fleets', fleets);
end
$$;
revoke all on function app_private.delete_faction_and_reassign(text) from public, anon;
grant execute on function app_private.delete_faction_and_reassign(text) to authenticated;

create function public.delete_faction_and_reassign(p_id text)
returns jsonb language sql security invoker set search_path = '' as $$
  select app_private.delete_faction_and_reassign(p_id)
$$;
revoke all on function public.delete_faction_and_reassign(text) from public, anon;
grant execute on function public.delete_faction_and_reassign(text) to authenticated;
