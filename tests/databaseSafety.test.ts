/// <reference types="node" />
// @vitest-environment node
import { PGlite } from '@electric-sql/pglite';
import { readFileSync, readdirSync } from 'node:fs';
import { beforeAll, afterAll, beforeEach, it, expect } from 'vitest';
import { shipCatalog } from '../src/data/shipCatalog';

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
    '20260215202132',
    '20260228181735',
    '20260303030916',
    '20260303033019',
    '20260303035456',
    '20260304022619',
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
    insert into custom_systems(id,name,planets) values
      ('legacy','Legacy','[{"faction":"gone","factionControl":{"gone":60,"neutral":40}}]'),
      ('beside','Beside','[]');
    insert into custom_fleets(id,name,faction) values
      ('legacy','Legacy','gone'),('beside','Beside','neutral');
    delete from custom_factions where id='contested';
    delete from app_settings where key='current_year';
  `);
  for (const file of readdirSync(dir).sort()) {
    if (file >= '20261230120000') await db.exec(readFileSync(dir + '/' + file, 'utf8'));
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
  expect((await db.query("select planets from custom_systems where id='one'")).rows).toEqual([
    {
      planets: [
        { faction: 'neutral', legacy: 42 },
        // The other one holds more than Neutral, so the planet is theirs.
        { faction: 'other', factionControl: { neutral: 35, other: 65 } },
      ],
    },
  ]);
  expect((await db.query("select faction from custom_fleets where id='two'")).rows).toEqual([
    { faction: 'neutral' },
  ]);
  expect((await db.query("select id from custom_factions where id='former'")).rows).toEqual([]);
  await expect(db.query("update custom_fleets set faction='former'")).rejects.toThrow();
});

it.each([
  [
    { gone1: null, neutral: 35, other: 65 },
    { neutral: 35, other: 65 },
  ],
  [
    { gone1: 25, neutral: null, other: 75 },
    { neutral: 25, other: 75 },
  ],
  [
    { gone1: null, neutral: null, other: 100 },
    { neutral: null, other: 100 },
  ],
  [
    { gone1: '25', neutral: '10', other: 65 },
    { neutral: 35, other: 65 },
  ],
  // The map counts none of these as a share, so they hand over nothing.
  [
    { gone1: -5, neutral: 20, other: 80 },
    { neutral: 20, other: 80 },
  ],
  [
    { gone1: '', neutral: 20, other: 80 },
    { neutral: 20, other: 80 },
  ],
  [
    { gone1: 30, neutral: 'none', other: 70 },
    { neutral: 30, other: 70 },
  ],
  // These are numbers to the map as well.
  [
    { gone1: '1e1', neutral: ' +2.5e1 ', other: '65.' },
    { neutral: 35, other: '65.' },
  ],
  [
    { gone1: 12.5, neutral: { a: 1 }, other: 87.5 },
    { neutral: 12.5, other: 87.5 },
  ],
])('hands over only what is there when shares are odd (%j)', async (before, after) => {
  await db.exec(`
    begin;
    insert into custom_factions(id,label,marker_color,bar_color) values
      ('gone1','Gone','red','red'),('other','Other','red','red');
  `);
  try {
    await db.query("insert into custom_systems(id,name,planets) values ('odd','Odd',$1)", [
      JSON.stringify([{ faction: 'other', factionControl: before }]),
    ]);
    await db.query("select delete_faction_and_reassign('gone1')");
    expect((await db.query("select planets from custom_systems where id='odd'")).rows).toEqual([
      { planets: [{ faction: 'other', factionControl: after }] },
    ]);
  } finally {
    await db.exec('rollback');
  }
});

const OWNERS: Array<[why: string, before: object, after: object]> = [
  [
    'the largest holder, once Neutral has the share',
    { faction: 'other', factionControl: { gone1: 30, neutral: 30, other: 40 } },
    { faction: 'neutral', factionControl: { neutral: 60, other: 40 } },
  ],
  [
    'whoever had it, on a tie with Neutral',
    { faction: 'other', factionControl: { gone1: 20, neutral: 30, other: 50 } },
    { faction: 'other', factionControl: { neutral: 50, other: 50 } },
  ],
  [
    'whoever holds no share, until someone picks',
    { faction: 'contested', factionControl: { gone1: 30, neutral: 30, other: 40 } },
    { faction: 'contested', factionControl: { neutral: 60, other: 40 } },
  ],
  [
    'Neutral, which takes over everything the faction had',
    { faction: 'gone1', factionControl: { gone1: 60, other: 40 } },
    { faction: 'neutral', factionControl: { neutral: 60, other: 40 } },
  ],
  [
    'the largest holder, if that is more than Neutral gets',
    { faction: 'gone1', factionControl: { gone1: 40, neutral: 5, other: 55 } },
    { faction: 'other', factionControl: { neutral: 45, other: 55 } },
  ],
  [
    'Neutral, if the faction controlled it without a share',
    { faction: 'gone1', factionControl: { other: 100 } },
    { faction: 'neutral', factionControl: { other: 100 } },
  ],
  [
    'whoever had it, if the faction held nothing',
    { faction: 'other', factionControl: { gone1: 0, neutral: 60, other: 40 } },
    { faction: 'other', factionControl: { neutral: 60, other: 40 } },
  ],
  [
    'nobody in an old row that names nobody',
    { factionControl: { gone1: 30, neutral: 30, other: 40 } },
    { factionControl: { neutral: 60, other: 40 } },
  ],
];
it.each(OWNERS)('leaves a planet to %s', async (_, before, after) => {
  await db.exec(`
    begin;
    insert into custom_factions(id,label,marker_color,bar_color) values
      ('gone1','Gone','red','red'),('other','Other','red','red') on conflict do nothing;
  `);
  try {
    await db.query("insert into custom_systems(id,name,planets) values ('odd','Odd',$1)", [
      JSON.stringify([null, before, 'odd']),
    ]);
    await db.query("select delete_faction_and_reassign('gone1')");
    expect((await db.query("select planets from custom_systems where id='odd'")).rows).toEqual([
      { planets: [null, after, 'odd'] },
    ]);
  } finally {
    await db.exec('rollback');
  }
});

it('has a year to change, even where that setting was missing', async () => {
  const { rows } = await db.query("select value from app_settings where key='current_year'");
  expect(rows).toEqual([{ value: 180 }]);
});

it('accepts a built-in faction whose row was missing before the migration', async () => {
  await db.exec(
    "begin; insert into custom_fleets(id,name,faction) values ('new','New','contested')",
  );
  await db.exec('rollback');
});

it('adds a place for icons without touching a stored faction', async () => {
  const file = readdirSync('supabase/migrations').find((f) => f.endsWith('add_faction_icon.sql'));
  const sql = readFileSync(`supabase/migrations/${file}`, 'utf8');
  const rows = async () =>
    (await db.query<object>('select * from custom_factions order by id')).rows;
  await db.exec('reset role; begin; alter table custom_factions drop column icon;');
  try {
    const before = await rows();
    expect(before.length).toBeGreaterThan(4);
    await db.exec(sql);
    expect(await rows()).toEqual(before.map((row) => ({ ...row, icon: null })));
    // Running it twice, as with the full schema file, does no harm.
    await db.exec(sql);
  } finally {
    await db.exec('rollback');
  }
});

it('keeps an icon when a tab with the released version of the map edits its faction', async () => {
  await db.exec('begin');
  await db.exec(`insert into custom_factions(id,label,marker_color,bar_color,icon)
    values ('clans','Clans','red','red','mandalorian')`);
  // What the server makes of the whole row that version sends.
  await db.exec(`insert into custom_factions(id,label,marker_color,bar_color,sort_order,is_builtin,created_by)
    values ('clans','Renamed','blue','blue',9,false,'${admin}') on conflict (id) do update set
    id=excluded.id, label=excluded.label, marker_color=excluded.marker_color, bar_color=excluded.bar_color,
    sort_order=excluded.sort_order, is_builtin=excluded.is_builtin, created_by=excluded.created_by`);
  const { rows } = await db.query("select label, icon from custom_factions where id='clans'");
  await db.exec('rollback');
  expect(rows).toEqual([{ label: 'Renamed', icon: 'mandalorian' }]);
});

it('accepts every ship of the catalogue as a lead ship, and nothing else', async () => {
  const fly = (model: string) =>
    db.query("insert into custom_fleets(id,name,model_type) values ('ship','Ship',$1)", [model]);
  const accepted = async (model: string) => {
    await db.exec('begin');
    try {
      await fly(model);
      return true;
    } catch (error) {
      expect(String(error)).toContain('custom_fleets_model_type_check');
      return false;
    } finally {
      await db.exec('rollback');
    }
  };
  for (const { modelType } of shipCatalog)
    expect([modelType, await accepted(modelType)]).toEqual([modelType, true]);
  expect(await accepted('venator')).toBe(false);
  expect(await accepted('death_star')).toBe(false);
});

it('keeps the full schema file in step with the list of lead ships', () => {
  const lists = [
    ...readFileSync('supabase/migration.sql', 'utf8').matchAll(
      /check \(model_type in \((.*?)\)\)/g,
    ),
  ];
  expect(lists).toHaveLength(2);
  for (const [, list] of lists) {
    const names = list.split(',').map((name) => name.trim().replace(/'/g, ''));
    expect(names.sort()).toEqual(shipCatalog.map((ship) => ship.modelType).sort());
  }
});

it('rolls faction removal back on a failed transfer and rejects stale system assignments', async () => {
  await db.exec(`
    insert into custom_factions(id,label,marker_color,bar_color) values ('bad','Bad','red','red');
    insert into custom_systems(id,name,planets) values ('invalid','Invalid','[{"factionControl":{"bad":10}}]');
    insert into custom_fleets(id,name,faction) values ('unmoved','Unmoved','bad');
    reset role;
    alter table custom_fleets add constraint stuck check (id <> 'unmoved' or faction = 'bad');
  `);
  await asUser(admin);
  await expect(db.query("select delete_faction_and_reassign('bad')")).rejects.toThrow(/stuck/);
  const { rows } = await db.query("select planets from custom_systems where id='invalid'");
  expect(rows).toEqual([{ planets: [{ factionControl: { bad: 10 } }] }]);
  expect((await db.query("select id from custom_factions where id='bad'")).rows).toHaveLength(1);
  expect((await db.query("select faction from custom_fleets where id='unmoved'")).rows).toEqual([
    { faction: 'bad' },
  ]);
  await db.exec('reset role; alter table custom_fleets drop constraint stuck');
  await asUser(admin);
  await expect(
    db.query(
      `insert into custom_systems(id,name,planets) values ('stale','Stale','[{"factionControl":{"missing":100}}]')`,
    ),
  ).rejects.toThrow(/no longer exists/);
});

/** What the app sent before it saved only changed columns: every column of every changed row. */
const upsertSystems = (rows: string) =>
  `insert into custom_systems(id,name,position_x,planets) values ${rows} on conflict (id) do update
   set name=excluded.name, position_x=excluded.position_x, planets=excluded.planets`;
const upsertFleets = (rows: string) =>
  `insert into custom_fleets(id,name,faction,position_x) values ${rows} on conflict (id) do update
   set name=excluded.name, faction=excluded.faction, position_x=excluded.position_x`;
const LEGACY = '[{"faction":"gone","factionControl":{"gone":60,"neutral":40}}]';

it('lets whole rows through that already named a faction without a row', async () => {
  await db.query(upsertSystems(`('legacy','Legacy',7,'${LEGACY}'),('beside','Beside',7,'[]')`));
  await db.query(upsertFleets("('legacy','Legacy','gone',7),('beside','Beside','neutral',7)"));
  for (const table of ['custom_systems', 'custom_fleets']) {
    const query = `select position_x from ${table} where id in ('legacy','beside')`;
    expect((await db.query(query)).rows).toEqual([{ position_x: 7 }, { position_x: 7 }]);
  }
});

it('still refuses a missing faction that the stored row did not name', async () => {
  const gone = /no longer exists/;
  const planets = (faction: string) => `[{"faction":"gone"},{"faction":"${faction}"}]`;
  await expect(
    db.query(upsertSystems(`('legacy','Legacy',8,'${planets('other')}')`)),
  ).rejects.toThrow(gone);
  await expect(db.query(upsertFleets("('legacy','Legacy','other',8)"))).rejects.toThrow(gone);
  // The row that does name it is another one.
  await expect(
    db.query(upsertSystems(`('beside','Beside',8,'${planets('neutral')}')`)),
  ).rejects.toThrow(gone);
  await expect(db.query(upsertFleets("('beside','Beside','gone',8)"))).rejects.toThrow(gone);
  // A new row has nothing stored to go by.
  await expect(
    db.query(upsertSystems(`('fresh','Fresh',8,'${planets('neutral')}')`)),
  ).rejects.toThrow(gone);
  await expect(db.query(upsertFleets("('fresh','Fresh','gone',8)"))).rejects.toThrow(gone);
});

it('does not bring a deleted faction back through a whole row from an old tab', async () => {
  await db.exec(`
    insert into custom_factions(id,label,marker_color,bar_color) values ('brief','Brief','red','red');
    insert into custom_systems(id,name,planets) values ('held','Held','[{"faction":"brief"}]');
    insert into custom_fleets(id,name,faction) values ('held','Held','brief');
  `);
  await db.query("select delete_faction_and_reassign('brief')");
  await expect(
    db.query(upsertSystems(`('held','Held',9,'[{"faction":"brief"}]')`)),
  ).rejects.toThrow(/no longer exists/);
  await expect(db.query(upsertFleets("('held','Held','brief',9)"))).rejects.toThrow(
    /no longer exists/,
  );
});

/** Which stored pieces hold a large column. The same ones after an update means nothing was sent. */
async function piecesOf(table: string, column: string, id: string) {
  await db.exec('reset role');
  const [{ toast }] = (
    await db.query<{ toast: string }>(
      `select reltoastrelid::regclass::text as toast from pg_class where oid='${table}'::regclass`,
    )
  ).rows;
  const pieces = await db.query(`select distinct chunk_id from ${toast}`);
  const list = await db.query(`select md5(${column}::text) as sum from ${table} where id=$1`, [id]);
  await asUser(admin);
  return { pieces: JSON.stringify(pieces.rows), list: JSON.stringify(list.rows) };
}
const LARGE = `(select jsonb_agg(jsonb_build_object('faction','away','name',md5(i::text)||md5((-i)::text)))
  from generate_series(1,200) i)`;

/*
 * A large list that an update does not write is left out of its live message, and tabs on the
 * version before this one read that as an empty list.
 */
it.each([
  [
    'custom_fleets',
    'composition',
    'a faction is deleted',
    `select delete_faction_and_reassign('away')`,
  ],
  [
    'custom_fleets',
    'composition',
    'an account is deleted',
    'update custom_fleets set created_by=null',
  ],
  [
    'custom_systems',
    'planets',
    'an account is deleted',
    'update custom_systems set created_by=null',
  ],
])('sends the whole list from %s (%s) when %s', async (table, column, _, change) => {
  await db.exec(`
    begin;
    insert into custom_factions(id,label,marker_color,bar_color) values ('away','Away','red','red');
    insert into custom_fleets(id,name,faction,composition) values ('big','Big','away',${LARGE});
    insert into custom_systems(id,name,planets) values ('big','Big',${LARGE});
    delete from custom_${table === 'custom_fleets' ? 'systems' : 'fleets'} where id='big';
  `);
  try {
    const before = await piecesOf(table, column, 'big');
    await db.query(change);
    const after = await piecesOf(table, column, 'big');
    expect(after.pieces).not.toBe(before.pieces);
    expect(after.list).toBe(before.list);
  } finally {
    await db.exec('rollback');
  }
});

it('leaves lists alone that are missing or something else', async () => {
  const odd = ['null', `'null'`, `'"text"'`, `'{"a":1}'`, `'7'`, `'[]'`, `'[null]'`];
  // The columns cannot be empty today. Nothing here should depend on that.
  await db.exec(`
    reset role;
    begin;
    alter table custom_fleets alter composition drop not null;
    alter table custom_systems alter planets drop not null;
    insert into custom_factions(id,label,marker_color,bar_color) values ('away','Away','red','red');
  `);
  await asUser(admin);
  try {
    for (const [i, value] of odd.entries()) {
      await db.exec(`
        insert into custom_fleets(id,name,faction,composition) values ('odd${i}','Odd','away',${value});
        insert into custom_systems(id,name,planets) values ('odd${i}','Odd',${value});
      `);
    }
    const read = async () =>
      (
        await db.query(`
          select id, composition::text as list from custom_fleets where id like 'odd%'
          union all select 's'||id, planets::text from custom_systems where id like 'odd%' order by 1`)
      ).rows;
    const before = await read();
    await db.query("select delete_faction_and_reassign('away')");
    await db.query("update custom_systems set position_x=position_x+1 where id like 'odd%'");
    expect(await read()).toEqual(before);
    expect(
      (await db.query("select distinct faction from custom_fleets where id like 'odd%'")).rows,
    ).toEqual([{ faction: 'neutral' }]);
  } finally {
    await db.exec('rollback');
  }
});

it('stamps a row when it is written, not when the transaction began', async () => {
  await db.exec('begin; select pg_sleep(0.01)');
  try {
    const stamps = async () =>
      (
        await db.query<{ at: string; late: boolean }>(
          `select updated_at::text as at, updated_at > now() as late from custom_systems
           where id in ('one','beside') order by id`,
        )
      ).rows;
    const move = "update custom_systems set position_x=position_x+1 where id in ('one','beside')";
    await db.query(move);
    const first = await stamps();
    expect(first.map((r) => r.late)).toEqual([true, true]);
    // The version check of a save goes by the exact stamp, for every row of a larger update.
    for (const [i, id] of ['beside', 'one'].entries()) {
      const save = `update custom_systems set name=name where id='${id}' and updated_at='${first[i].at}' returning id`;
      expect((await db.query(save)).rows).toHaveLength(1);
      expect((await db.query(save)).rows).toHaveLength(0);
    }
    const second = await stamps();
    expect(second[0].at > first[0].at && second[1].at > first[1].at).toBe(true);
  } finally {
    await db.exec('rollback');
  }
});

it('gives every version of a row a newer stamp, even when the clock went back', async () => {
  await db.exec(`
    reset role;
    begin;
    alter table custom_systems disable trigger custom_systems_updated_at;
    update custom_systems set updated_at=now() + interval '1 minute' where id='one';
    alter table custom_systems enable trigger custom_systems_updated_at;
  `);
  try {
    const save =
      "update custom_systems set name=name where id='one' returning updated_at::text as at";
    const ahead = await db.query<{ at: string }>(
      "select updated_at::text as at from custom_systems where id='one'",
    );
    const stamps = [ahead.rows[0].at];
    for (let i = 0; i < 3; i++) stamps.push((await db.query<{ at: string }>(save)).rows[0].at);
    expect(new Set(stamps).size).toBe(4);
    expect([...stamps].sort()).toEqual(stamps);
  } finally {
    await db.exec('rollback');
  }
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
