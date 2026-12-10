-- Lets members record changes to their own account in the audit log. The audit_logs insert
-- policy only admits admins, so these writes were silently rejected. This function accepts only
-- self-service actions and always records the caller as both actor and target.
create or replace function app_private.log_own_action(p_action text, p_details jsonb default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
begin
  if v_user_id is null then
    raise exception 'Not authenticated';
  end if;

  if p_action is null or p_action not in (
    'password_changed',
    'email_changed',
    'password_reset_completed',
    'display_name_changed'
  ) then
    raise exception 'Action % cannot be recorded by members', p_action;
  end if;

  if p_details is not null
     and (jsonb_typeof(p_details) <> 'object' or length(p_details::text) > 1024) then
    raise exception 'Details must be a JSON object of at most 1024 characters';
  end if;

  insert into public.audit_logs (user_id, action, entity_type, entity_id, entity_name, details)
  values (
    v_user_id,
    p_action,
    'user',
    v_user_id::text,
    coalesce((select display_name from public.profiles where id = v_user_id), ''),
    p_details
  );
end;
$$;

revoke all on function app_private.log_own_action(text, jsonb) from public, anon;
grant execute on function app_private.log_own_action(text, jsonb) to authenticated, service_role;

create or replace function public.log_own_action(p_action text, p_details jsonb default null)
returns void
language sql
security invoker
set search_path = ''
as $$
  select app_private.log_own_action(p_action, p_details)
$$;

revoke execute on function public.log_own_action(text, jsonb) from public, anon;
grant execute on function public.log_own_action(text, jsonb) to authenticated;
