create or replace function app_private.delete_faction_and_reassign(p_id text)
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
    -- Stop at the first reference instead of collecting every distinct faction in the system.
    -- Only objects have share keys. The ? operator also matches strings and array elements.
    where exists (
      select 1 from jsonb_array_elements(
        case when jsonb_typeof(s.planets) = 'array' then s.planets else '[]'::jsonb end
      ) as p(planet)
      where planet->>'faction' = p_id
         or (jsonb_typeof(planet->'factionControl') = 'object' and (planet->'factionControl') ? p_id)
    )
    returning s.*
  ) select coalesce(jsonb_agg(changed), '[]'::jsonb) into systems from changed;

  with changed as (
    update public.custom_fleets set faction = 'neutral' where faction = p_id returning *
  ) select coalesce(jsonb_agg(changed), '[]'::jsonb) into fleets from changed;
  return jsonb_build_object('systems', systems, 'fleets', fleets);
end
$$;
