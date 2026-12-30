/// <reference types="node" />
// @vitest-environment node
import { PGlite } from '@electric-sql/pglite';
import { readFileSync, readdirSync } from 'node:fs';
import { beforeAll, afterAll, beforeEach, it, expect } from 'vitest';

// Isolated PostgreSQL, with auth.uid() supplied by a session setting in place of a JWT.
const db = new PGlite();
const admin = '10000000-0000-0000-0000-000000000001';
const boss = '10000000-0000-0000-0000-000000000002';
async function asUser(uid: string) {
  await db.exec(`set role authenticated; set test.uid='${uid}';`);
}

beforeAll(async () => {
  await db.exec(`
    create role authenticated; create role anon; create role service_role;
    create schema auth;
    create table auth.users(id uuid primary key,email text,raw_user_meta_data jsonb);
    create function auth.uid() returns uuid language sql stable as $$ select current_setting('test.uid')::uuid $$;
    grant usage on schema auth to authenticated;
    create table public.feedback(id uuid);
    alter default privileges in schema public grant select, insert,update,delete on tables to authenticated;
  `);
  await db.exec(readFileSync('supabase/baseline.sql', 'utf8'));
  const dir = 'supabase/migrations';
  const versions = [
    '20260212173931',
    '20260214195743',
    '20260228181735',
    '20260309193958',
    '20260310133231',
    '20260315203026',
    '20260430153540',
    '20261210173620',
  ];
  for (const file of readdirSync(dir).sort()) {
    if (versions.includes(file.slice(0, 14))) await db.exec(readFileSync(dir + '/' + file, 'utf8'));
  }
  await db.exec(`
    insert into auth.users values ('${admin}','admin@example.test','{}'),('${boss}','boss@example.test','{}');
    update profiles set role=case when id='${boss}' then 'bossman' else 'admin' end;
    insert into articles(slug,title,author_id,published) values ('private','Secret','${boss}',false),('live','Public title','${boss}',true);
    insert into notifications(type,title,message,href) values ('article','New Blog Post','Secret','/news/private');
    insert into audit_logs(action,entity_type,details) values ('email_changed','user','{"newEmail":"private@example.test"}');
    insert into custom_factions(id,label,marker_color,bar_color) values ('former','Former','red','red');
    insert into custom_systems(id,name,planets) values ('one','One','[{"faction":"former","legacy":42},{"faction":"neutral","factionControl":{"former":25,"neutral":10,"other":65}}]');
    insert into custom_fleets(id,name,faction) values ('two','Two','former');
    delete from custom_factions where id='contested';
  `);
  for (const file of readdirSync(dir).sort()) {
    if (['20261230120000', '20261230121000', '20261230122000'].includes(file.slice(0, 14)))
      await db.exec(readFileSync(dir + '/' + file, 'utf8'));
  }
}, 30000);
beforeEach(() => asUser(admin));
afterAll(() => db.close());

it('blocks standalone faction deletes and transfers only the removed faction and its shares', async () => {
  await expect(db.query("delete from custom_factions where id='former'")).rejects.toThrow(
    /permission denied/,
  );
  await expect(db.query("select delete_faction_and_reassign('neutral')")).rejects.toThrow();
  await db.query("select delete_faction_and_reassign('former')");
  expect((await db.query('select planets from custom_systems')).rows).toEqual([
    {
      planets: [
        { faction: 'neutral', legacy: 42 },
        { faction: 'neutral', factionControl: { neutral: 35, other: 65 } },
      ],
    },
  ]);
  expect((await db.query('select faction from custom_fleets')).rows).toEqual([
    { faction: 'neutral' },
  ]);
  expect((await db.query("select id from custom_factions where id='former'")).rows).toEqual([]);
  await expect(db.query("update custom_fleets set faction='former'")).rejects.toThrow();
});

it('accepts a built-in faction whose row was missing before the migration', async () => {
  await db.exec(
    "begin; insert into custom_fleets(id,name,faction) values ('new','New','contested')",
  );
  await db.exec('rollback');
});

it('rolls faction removal back on a failed transfer and rejects stale system assignments', async () => {
  await db.exec(`
    insert into custom_factions(id,label,marker_color,bar_color) values ('bad','Bad','red','red');
    insert into custom_systems(id,name,planets) values ('invalid','Invalid','[{"factionControl":{"bad":"invalid"}}]');
    insert into custom_fleets(id,name,faction) values ('unmoved','Unmoved','bad');
  `);
  await expect(db.query("select delete_faction_and_reassign('bad')")).rejects.toThrow(/numeric/);
  expect((await db.query("select id from custom_factions where id='bad'")).rows).toHaveLength(1);
  expect((await db.query("select faction from custom_fleets where id='unmoved'")).rows).toEqual([
    { faction: 'bad' },
  ]);
  await expect(
    db.query(
      `insert into custom_systems(id,name,planets) values ('stale','Stale','[{"factionControl":{"missing":100}}]')`,
    ),
  ).rejects.toThrow(/no longer exists/);
});

it('redacts existing email changes through the RPC and table, retaining the original for bossman', async () => {
  const page = "select details from fetch_audit_logs_page() where action='email_changed'";
  expect((await db.query(page)).rows).toEqual([{ details: null }]);
  expect((await db.query('select details from fetch_safe_audit_logs_page()')).rows).toEqual([
    { details: null },
  ]);
  expect(
    (await db.query("select details from audit_logs where action='email_changed'")).rows,
  ).toEqual([]);
  await asUser(boss);
  expect((await db.query(page)).rows).toEqual([{ details: { newEmail: 'private@example.test' } }]);
});

it('drops new email details even from old clients', async () => {
  await db.query(`select log_own_action('email_changed','{"newEmail":"another@example.test"}')`);
  await asUser(boss);
  expect((await db.query('select details from audit_logs where user_id=$1', [admin])).rows).toEqual(
    [{ details: null }],
  );
});

it('blocks draft announcements on insert and update and hides old unpublished links', async () => {
  await asUser(boss);
  await expect(
    db.query(
      "insert into notifications(type,title,message,href) values ('article','New Blog Post','Secret','/news/private')",
    ),
  ).rejects.toThrow();
  await expect(
    db.query("select announce_article(id) from articles where slug='private'"),
  ).rejects.toThrow();
  await db.query("select announce_article(id) from articles where slug='live'");
  await expect(
    db.query("update notifications set href='/news/private' where href='/news/live'"),
  ).rejects.toThrow();
  await db.query(
    "insert into notifications(type,title,href) values ('update','Update','/services')",
  );
  await asUser(admin);
  expect((await db.query('select href,message from notifications order by href')).rows).toEqual([
    { href: '/news/live', message: 'Public title' },
    { href: '/services', message: null },
  ]);
  await expect(
    db.query("select announce_article(id) from articles where slug='live'"),
  ).rejects.toThrow();
  await asUser(boss);
  await db.query("update articles set published=false where slug='live'");
  await asUser(admin);
  expect((await db.query('select href from notifications')).rows).toEqual([{ href: '/services' }]);
});
