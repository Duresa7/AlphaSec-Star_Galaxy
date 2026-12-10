-- Changes production has that no migration records, made outside the migration history. Only the
-- local stack loads this file, after the migrations, so its schema matches production. When a
-- migration starts recording one of these, remove it here.
--
-- Production also differs from the migrations in letter case and whitespace inside the bodies of
-- handle_new_user() and update_updated_at(). That has no effect, so it is not replayed.

create index idx_app_settings_updated_by on public.app_settings using btree (updated_by);
create index idx_custom_factions_created_by on public.custom_factions using btree (created_by);

alter function public.cleanup_old_audit_logs() set search_path = '';

alter policy "custom_factions_insert" on public.custom_factions
  to public
  with check (
    exists (
      select 1 from public.profiles
      where id = (select auth.uid()) and role in ('admin', 'bossman')
    )
  );

alter policy "custom_factions_update" on public.custom_factions
  to public
  using (
    exists (
      select 1 from public.profiles
      where id = (select auth.uid()) and role in ('admin', 'bossman')
    )
  );

alter policy "custom_factions_delete" on public.custom_factions
  to public
  using (
    not is_builtin
    and exists (
      select 1 from public.profiles
      where id = (select auth.uid()) and role in ('admin', 'bossman')
    )
  );
