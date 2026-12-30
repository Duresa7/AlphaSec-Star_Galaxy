-- Derive both the headline and destination from the current article. The
-- existing bossman-only insert policy applies to this invoker function.
create function public.announce_article(p_article_id uuid)
returns void language plpgsql security invoker set search_path = '' as $$
begin
  insert into public.notifications(type, title, message, href)
    select 'article', 'New Blog Post', title, '/news/' || slug
    from public.articles where id = p_article_id and published
    for share;
  if not found then raise exception 'Article is not published'; end if;
end
$$;
revoke all on function public.announce_article(uuid) from public, anon;
grant execute on function public.announce_article(uuid) to authenticated;

-- Direct writes from older clients must pass the same check. Keep a shared
-- row lock until commit so unpublishing cannot race a validated announcement.
create function app_private.check_article_notification()
returns trigger language plpgsql security invoker set search_path = '' as $$
begin
  if new.type = 'article' or new.href like '/news/%' then
    perform 1 from public.articles a
    where a.published and new.href = '/news/' || a.slug
      and new.type = 'article' and new.title = 'New Blog Post' and new.message = a.title
    for share;
    if not found then raise exception 'Invalid or unpublished article announcement'; end if;
  end if;
  return new;
end
$$;
revoke all on function app_private.check_article_notification() from public, anon, authenticated;
create trigger check_article_notification before insert or update on public.notifications
  for each row execute function app_private.check_article_notification();

-- Keep history intact, but suppress old links to drafts or deleted posts.
alter policy "Authenticated users can read notifications" on public.notifications
using (
  (type <> 'article' and href not like '/news/%')
  or exists (select 1 from public.articles a where a.published and notifications.href = '/news/' || a.slug)
);
