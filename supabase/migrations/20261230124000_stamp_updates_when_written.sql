-- now() is when the transaction began. A save that began first and landed second was stamped as
-- the older of the two, so open maps ignored it. The trigger runs once the row is locked, which
-- puts the stamps of one row in the order in which its versions were stored. A save is refused
-- unless it names the current stamp, so each one is also newer than the last if the clock is not.
create or replace function public.update_updated_at()
returns trigger
language plpgsql
security definer set search_path = ''
as $$
begin
  new.updated_at = greatest(clock_timestamp(), old.updated_at + interval '1 microsecond');
  return new;
end;
$$;
