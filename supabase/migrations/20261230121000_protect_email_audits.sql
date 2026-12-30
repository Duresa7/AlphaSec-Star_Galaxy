-- The RPC still lists email-change events. Direct reads cannot project a
-- redacted column through RLS, so withhold those rows from ordinary admins.
alter policy audit_logs_select on public.audit_logs using (
  (select app_private.current_user_role()) = 'bossman'
  or ((select app_private.current_user_role()) = 'admin' and action <> 'email_changed')
);

create function app_private.omit_email_change_details()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.details := null;
  return new;
end
$$;
revoke all on function app_private.omit_email_change_details() from public, anon, authenticated;
create trigger omit_email_change_details before insert on public.audit_logs
  for each row when (new.action = 'email_changed')
  execute function app_private.omit_email_change_details();

-- Both old and new endpoints use this same role-checked projection.
create or replace function app_private.fetch_audit_logs_page(
  p_limit integer default 40,
  p_offset integer default 0,
  p_query text default null,
  p_since timestamptz default null,
  p_action text default null
)
returns table (
  id bigint,
  user_id uuid,
  action text,
  entity_type text,
  entity_id text,
  entity_name text,
  details jsonb,
  created_at timestamptz,
  display_name text
)
language sql
stable
security definer
set search_path = ''
as $$
  with nq as (
    select
      nullif(btrim(p_query), '') as q,
      nullif(btrim(p_action), '') as a
  )
  select
    logs.id,
    logs.user_id,
    logs.action,
    logs.entity_type,
    logs.entity_id,
    logs.entity_name,
    case when logs.action = 'email_changed' and app_private.current_user_role() <> 'bossman'
      then null else logs.details end,
    logs.created_at,
    profiles.display_name
  from public.audit_logs logs
  left join public.profiles profiles on profiles.id = logs.user_id
  cross join nq
  where app_private.current_user_role() in ('admin', 'bossman')
    and (
      nq.q is null
      or logs.action ilike '%' || nq.q || '%'
      or logs.entity_name ilike '%' || nq.q || '%'
      or logs.entity_id ilike '%' || nq.q || '%'
      or coalesce(profiles.display_name, '') ilike '%' || nq.q || '%'
    )
    and (p_since is null or logs.created_at >= p_since)
    and (nq.a is null or logs.action = nq.a)
  order by logs.created_at desc, logs.id desc
  limit least(greatest(coalesce(p_limit, 40), 1), 100)
  offset greatest(coalesce(p_offset, 0), 0)
$$;

-- A separate name lets clients detect an older, unredacted server.
create or replace function public.fetch_safe_audit_logs_page(
  p_limit integer default 40,
  p_offset integer default 0,
  p_query text default null,
  p_since timestamptz default null,
  p_action text default null
)
returns table (
  id bigint,
  user_id uuid,
  action text,
  entity_type text,
  entity_id text,
  entity_name text,
  details jsonb,
  created_at timestamptz,
  display_name text
)
language sql
stable
security invoker
set search_path = ''
as $$
  select *
  from app_private.fetch_audit_logs_page(p_limit, p_offset, p_query, p_since, p_action)
$$;

revoke execute on function public.fetch_safe_audit_logs_page(integer, integer, text, timestamptz, text) from public, anon;
grant execute on function public.fetch_safe_audit_logs_page(integer, integer, text, timestamptz, text) to authenticated;
