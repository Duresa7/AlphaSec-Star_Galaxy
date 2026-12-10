-- Test accounts for the local stack only. Every password account uses LocalPassw0rd!
-- Keep in sync with e2e/support/accounts.ts.

begin;

with accounts (id, email, display_name, provider) as (
  values
    ('00000000-0000-4000-8000-000000000001'::uuid, 'member@example.com', 'Test Member', 'email'),
    ('00000000-0000-4000-8000-000000000002'::uuid, 'galaxy-member@example.com', 'Test Galaxy Member', 'email'),
    ('00000000-0000-4000-8000-000000000003'::uuid, 'admin@example.com', 'Test Admin', 'email'),
    ('00000000-0000-4000-8000-000000000004'::uuid, 'bossman@example.com', 'Test Bossman', 'email'),
    ('00000000-0000-4000-8000-000000000005'::uuid, 'google-member@example.com', 'Test Google Member', 'google')
)
insert into auth.users (
  instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
  confirmation_token, recovery_token, email_change, email_change_token_new,
  email_change_token_current, phone_change, phone_change_token, reauthentication_token
)
select
  '00000000-0000-0000-0000-000000000000', id, 'authenticated', 'authenticated', email,
  case when provider = 'email' then extensions.crypt('LocalPassw0rd!', extensions.gen_salt('bf')) else '' end,
  now(),
  jsonb_build_object('provider', provider, 'providers', jsonb_build_array(provider)),
  jsonb_build_object('display_name', display_name),
  now(), now(),
  '', '', '', '', '', '', '', ''
from accounts;

insert into auth.identities (id, user_id, provider_id, provider, identity_data, last_sign_in_at, created_at, updated_at)
select
  gen_random_uuid(),
  u.id,
  case when u.raw_app_meta_data ->> 'provider' = 'google' then '100000000000000000005' else u.id::text end,
  u.raw_app_meta_data ->> 'provider',
  jsonb_build_object(
    'sub', case when u.raw_app_meta_data ->> 'provider' = 'google' then '100000000000000000005' else u.id::text end,
    'email', u.email,
    'email_verified', true
  ),
  now(), now(), now()
from auth.users u
where u.id::text like '00000000-0000-4000-8000-%';

set local app.allow_profile_role_update = 'true';

update public.profiles set role = 'galaxy_user' where id = '00000000-0000-4000-8000-000000000002';
update public.profiles set role = 'admin' where id = '00000000-0000-4000-8000-000000000003';
update public.profiles set role = 'bossman' where id = '00000000-0000-4000-8000-000000000004';

commit;
