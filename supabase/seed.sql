-- Test accounts for the local stack only. Every password account uses LocalPassw0rd!
-- Keep in sync with e2e/support/accounts.ts.

begin;

create temp table seed_accounts (id, email, display_name, role, provider, provider_id) on commit drop as
values
  ('00000000-0000-4000-8000-000000000001'::uuid, 'member@example.com', 'Test Member', 'user', 'email', null),
  ('00000000-0000-4000-8000-000000000002'::uuid, 'galaxy-member@example.com', 'Test Galaxy Member', 'galaxy_user', 'email', null),
  ('00000000-0000-4000-8000-000000000003'::uuid, 'admin@example.com', 'Test Admin', 'admin', 'email', null),
  ('00000000-0000-4000-8000-000000000004'::uuid, 'bossman@example.com', 'Test Bossman', 'bossman', 'email', null),
  ('00000000-0000-4000-8000-000000000005'::uuid, 'google-member@example.com', 'Test Google Member', 'user', 'google', '100000000000000000005');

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
from seed_accounts;

insert into auth.identities (id, user_id, provider_id, provider, identity_data, last_sign_in_at, created_at, updated_at)
select
  gen_random_uuid(), id, coalesce(provider_id, id::text), provider,
  jsonb_build_object('sub', coalesce(provider_id, id::text), 'email', email, 'email_verified', true),
  now(), now(), now()
from seed_accounts;

-- Profiles are created by the on_auth_user_created trigger with the 'user' role.
set local app.allow_profile_role_update = 'true';

update public.profiles p
set role = a.role
from seed_accounts a
where p.id = a.id and a.role <> 'user';

commit;
