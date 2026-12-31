/*
 * A small Supabase that lives in memory and is spoken to over fetch and WebSocket, so that the real
 * client can be used in tests: signing in and renewing, row security, pages of 1,000 rows and the
 * live channel. It knows only what the map uses.
 */

export type Row = Record<string, unknown>;
export type Tables = Record<string, Row[]>;

export interface Answer {
  status: number;
  body: unknown;
  headers?: Record<string, string>;
}

export interface Request {
  method: string;
  table: string;
  params: URLSearchParams;
  /** Who asks. Null for a visitor who is not signed in. */
  user: string | null;
  body: unknown;
}

export const URL_BASE = 'https://fake.test';
export const PUBLIC_KEY = 'public-key';
export const STORAGE_KEY = 'sb-fake-auth-token';

const HOUR = 3600;

const EDITORS = ['admin', 'bossman'];
const MAP_TABLES = ['custom_systems', 'custom_fleets', 'custom_factions', 'app_settings'];

const FLOATS = ['position_x', 'position_y', 'position_z', 'marker_size'];
/** The database writes such a number with 15 digits, whatever it has stored. */
function asWritten(row: Row): Row {
  const written = structuredClone(row);
  for (const column of FLOATS) {
    const n = written[column];
    if (typeof n === 'number') written[column] = Number(n.toPrecision(15));
  }
  return written;
}

const refused: Answer = {
  status: 403,
  body: { code: '42501', message: 'new row violates row-level security policy' },
};
/** What the database says to a page that does not check what it writes over. */
const outdated: Answer = {
  status: 400,
  body: { code: 'P0001', message: 'This page is out of date. Reload it to change the map.' },
};
const offline = () => new TypeError('Failed to fetch');

/** What a filter compares with, as it is written in an address. */
const written = (value: unknown) => (value === null ? 'null' : String(value));

function matches(row: Row, column: string, condition: string) {
  const at = condition.indexOf('.');
  const operator = condition.slice(0, at);
  const operand = condition.slice(at + 1);
  const value = written(row[column]);
  if (operator === 'eq') return value === operand;
  if (operator === 'gt') return value > operand;
  if (operator === 'is') return value === operand;
  if (operator === 'in') {
    const list = operand.slice(1, -1).match(/"(?:[^"\\]|\\.)*"|[^,]+/g) ?? [];
    return list.map((item) => item.replace(/^"|"$/g, '')).includes(value);
  }
  return true;
}

const NOT_FILTERS = ['select', 'order', 'limit', 'offset', 'columns', 'on_conflict'];

export function fakeSupabase(tables: Tables) {
  let stamps = 0;
  let sockets: FakeSocket[] = [];
  const now = () => Math.floor(Date.now() / 1000) + server.ahead;

  const server = {
    tables,
    /** No answer holds more rows than this, whatever was asked for. */
    maxRows: 1000,
    /** What happens to a request to renew a session. */
    renewal: 'works' as 'works' | 'unreachable' | 'refused',
    /** After this many renewals the server wants no more of them for now. */
    mostRenewals: Infinity,
    /** How many seconds the clock of the server is ahead of the one here. */
    ahead: 0,
    /** Without it, no live connection can be made. */
    live: true,
    /** How long the server needs before it passes on changes to a channel that has joined. */
    listensAfter: 10,
    /** Whether pages from before the update are refused. */
    guarded: true,
    /** Every request for a table, in order. */
    requests: [] as Request[],
    renewals: 0,
    /** Changes an answer, or stands in for the whole request. */
    intercept: null as null | ((request: Request, go: () => Answer) => Answer | Promise<Answer>),
    rpc: null as null | ((name: string, args: unknown, user: string | null) => Answer),
    /** The columns of a change that a live message holds. */
    told: (row: Row, _changed: Row): Row => row,

    stamp: () =>
      new Date(Date.UTC(2026, 11, 30, 10) + ++stamps * 1000).toISOString().slice(0, -1) +
      '001+00:00',
    session,
    fetch: handle,
    WebSocket: undefined as unknown as typeof WebSocket,
    /** Sends what happened to everybody who listens and may see it. */
    tell(table: string, type: 'INSERT' | 'UPDATE' | 'DELETE', row: Row, changed: Row = row) {
      for (const socket of sockets) socket.hear(table, type, row, changed);
    },
    edit(table: string, id: string, patch: Row) {
      const row = tables[table].find((r) => r.id === id || r.key === id);
      if (!row) throw new Error(`No ${table}/${id}`);
      Object.assign(row, patch, { updated_at: server.stamp() });
      server.tell(table, 'UPDATE', row, patch);
    },
    add(table: string, row: Row) {
      const stored = { ...row, updated_at: server.stamp() };
      tables[table].push(stored);
      server.tell(table, 'INSERT', stored);
    },
    remove(table: string, id: string) {
      const at = tables[table].findIndex((r) => r.id === id);
      const [row] = tables[table].splice(at, 1);
      server.tell(table, 'DELETE', row);
    },
    /** The connection breaks, as it does when a laptop sleeps or the network goes. */
    drop() {
      for (const socket of [...sockets]) socket.lose();
    },
    /** The server ends every channel, but the connection stays. */
    closeChannels() {
      for (const socket of sockets) socket.closeChannels();
    },
    channels: () => sockets.flatMap((socket) => socket.listeners()),
  };

  let issued = 0;
  function session(user: string, lasts = HOUR) {
    const expires = now() + lasts;
    return {
      // Shaped like the real ones: whose it is can be read, and the last part would be the signature.
      access_token: ['member', btoa(JSON.stringify({ sub: user, exp: expires })), ++issued].join(
        '.',
      ),
      refresh_token: `renew.${user}.${issued}`,
      token_type: 'bearer',
      expires_in: lasts,
      expires_at: expires,
      user: account(user),
    };
  }
  const account = (id: string) => ({
    id,
    email: `${id}@example.test`,
    aud: 'authenticated',
    role: 'authenticated',
    user_metadata: {},
    app_metadata: {},
    identities: [],
    created_at: '2026-01-01T00:00:00Z',
  });

  /** Null for the public key. Throws for a session that ran out. */
  function whoIs(token: string | null | undefined) {
    const parts = (token ?? '').replace(/^Bearer /, '').split('.');
    if (parts[0] !== 'member') return null;
    const { sub, exp } = JSON.parse(atob(parts[1])) as { sub: string; exp: number };
    if (exp <= now()) throw new Error('JWT expired');
    return sub;
  }
  const roleOf = (user: string | null) =>
    user === null ? null : (tables.profiles.find((p) => p.id === user)?.role ?? 'user');

  function maySee(table: string, user: string | null) {
    const role = roleOf(user);
    if (table === 'profiles') {
      return (row: Row) => user !== null && (row.id === user || EDITORS.includes(String(role)));
    }
    if (!MAP_TABLES.includes(table)) return () => true;
    return () => role === 'galaxy_user' || EDITORS.includes(String(role));
  }

  async function handle(input: RequestInfo | URL, init: RequestInit = {}): Promise<Response> {
    const url = new URL(input instanceof Request ? input.url : String(input));
    const headers = new Headers(init.headers);
    const body: unknown = init.body ? JSON.parse(String(init.body)) : undefined;
    const { signal } = init;
    // Whoever asked can give up on it. What was sent can still arrive after that.
    const givenUp = new Promise<never>((_, reject) => {
      const stop = () => reject(new DOMException('The user aborted a request.', 'AbortError'));
      if (signal?.aborted) stop();
      signal?.addEventListener('abort', stop);
    });
    const {
      status,
      body: answer,
      headers: extra,
    } = await Promise.race([
      url.pathname.startsWith('/auth/')
        ? auth(url, headers, body)
        : rest(url, init.method ?? 'GET', headers, body),
      givenUp,
    ]);
    return new Response(status === 204 || init.method === 'HEAD' ? null : JSON.stringify(answer), {
      status,
      headers: { 'content-type': 'application/json', ...extra },
    });
  }

  function auth(url: URL, headers: Headers, body: unknown): Answer {
    if (url.pathname.endsWith('/token')) {
      const sent = body as { refresh_token?: string; email?: string };
      if (url.searchParams.get('grant_type') === 'password') {
        return { status: 200, body: session(String(sent.email).split('@')[0]) };
      }
      server.renewals++;
      if (server.renewal === 'unreachable') throw offline();
      if (server.renewals > server.mostRenewals) {
        return {
          status: 429,
          body: { code: 'over_request_rate_limit', message: 'Request rate limit reached' },
        };
      }
      if (server.renewal === 'refused') {
        return {
          status: 400,
          body: { code: 'refresh_token_not_found', message: 'Invalid Refresh Token' },
        };
      }
      return { status: 200, body: session(String(sent.refresh_token).split('.')[1]) };
    }
    if (url.pathname.endsWith('/user')) {
      const user = whoIs(headers.get('authorization'));
      if (user) return { status: 200, body: account(user) };
      return { status: 401, body: { code: 'no_authorization', message: 'Not signed in' } };
    }
    return { status: 204, body: null };
  }

  async function rest(url: URL, method: string, headers: Headers, body: unknown): Promise<Answer> {
    const table = url.pathname.replace('/rest/v1/', '');
    let user: string | null;
    try {
      user = whoIs(headers.get('authorization'));
    } catch {
      return { status: 401, body: { code: 'PGRST303', message: 'JWT expired' } };
    }
    const changesMap = MAP_TABLES.includes(table) || table === 'rpc/delete_faction_and_reassign';
    const reads = method === 'GET' || method === 'HEAD';
    if (server.guarded && changesMap && !reads && user !== null) {
      if (!/galaxy-map\/\d/.test(headers.get('x-client-info') ?? '')) return outdated;
    }
    if (table.startsWith('rpc/')) {
      return server.rpc?.(table.slice(4), body, user) ?? { status: 200, body: [] };
    }
    const request = { method, table, params: url.searchParams, user, body };
    server.requests.push(request);
    const go = () => query(request, headers);
    return server.intercept ? server.intercept(request, go) : go();
  }

  function query({ method, table, params, user, body }: Request, headers: Headers): Answer {
    const rows = (tables[table] ??= []);
    const prefer = headers.get('prefer') ?? '';
    const single = headers.get('accept')?.includes('pgrst.object') ?? false;
    const filters = [...params].filter(([key]) => !NOT_FILTERS.includes(key));
    const fits = (row: Row) => filters.every(([column, wanted]) => matches(row, column, wanted));
    const mayWrite = !MAP_TABLES.includes(table) || EDITORS.includes(String(roleOf(user)));
    let found = rows.filter(maySee(table, user)).filter(fits);

    if (method === 'POST') {
      if (!mayWrite) return refused;
      found = [];
      for (const sent of [body].flat() as Row[]) {
        const known = rows.find((r) => r.id !== undefined && r.id === sent.id);
        if (known && prefer.includes('ignore-duplicates')) continue;
        if (known && !prefer.includes('merge-duplicates')) {
          return { status: 409, body: { code: '23505', message: 'duplicate key' } };
        }
        const row = known ?? {};
        Object.assign(row, structuredClone(sent), { updated_at: server.stamp() });
        if (!known) rows.push(row);
        server.tell(table, known ? 'UPDATE' : 'INSERT', row, sent);
        found.push(row);
      }
    } else if (method === 'PATCH') {
      // Row security hides what may not be written. It does not say so.
      if (!mayWrite) found = [];
      for (const row of found) {
        Object.assign(row, structuredClone(body), { updated_at: server.stamp() });
        server.tell(table, 'UPDATE', row, body as Row);
      }
    } else if (method === 'DELETE') {
      if (!mayWrite) found = [];
      for (const row of found) {
        rows.splice(rows.indexOf(row), 1);
        server.tell(table, 'DELETE', row);
      }
    }

    const total = found.length;
    if (method === 'GET' || method === 'HEAD') {
      const [column, direction] = (params.get('order') ?? '').split('.');
      if (column) {
        const sign = direction === 'desc' ? -1 : 1;
        const number = (row: Row) => typeof row[column] === 'number';
        found = [...found].sort((a, b) =>
          number(a) && number(b)
            ? sign * (Number(a[column]) - Number(b[column]))
            : sign * (written(a[column]) < written(b[column]) ? -1 : 1),
        );
      }
      const asked = params.get('limit');
      found = found.slice(0, Math.min(asked === null ? Infinity : Number(asked), server.maxRows));
    }
    const columns = params.get('select');
    const names = columns && columns !== '*' ? columns.split(',').map((c) => c.trim()) : null;
    const sent = found
      .map(asWritten)
      .map((row) =>
        names ? Object.fromEntries(names.map((name) => [name, row[name] ?? null])) : row,
      );
    const extra = {
      'content-range': `${sent.length ? `0-${sent.length - 1}` : '*'}/${prefer.includes('count=') ? total : '*'}`,
    };
    if (single && sent.length !== 1) {
      return {
        status: 406,
        body: {
          code: 'PGRST116',
          message: 'Cannot coerce the result to a single JSON object',
          details: `The result contains ${sent.length} rows`,
        },
      };
    }
    return { status: 200, body: single ? sent[0] : sent, headers: extra };
  }

  /* ── The live connection ───────────────────────────────── */

  interface Listener {
    topic: string;
    joinRef: string | null;
    token: string | null;
    listening: boolean;
    bindings: Array<{ id: number; table: string }>;
  }

  class FakeSocket {
    static readonly CONNECTING = 0;
    static readonly OPEN = 1;
    static readonly CLOSING = 2;
    static readonly CLOSED = 3;
    readyState = 0;
    binaryType = 'arraybuffer';
    bufferedAmount = 0;
    onopen: ((event: unknown) => void) | null = null;
    onmessage: ((event: { data: string }) => void) | null = null;
    onclose: ((event: unknown) => void) | null = null;
    onerror: ((event: unknown) => void) | null = null;
    private channels: Listener[] = [];

    constructor(readonly url: string) {
      sockets.push(this);
      setTimeout(() => {
        if (this.readyState !== 0) return;
        if (!server.live) return this.lose();
        this.readyState = 1;
        this.onopen?.({});
      }, 0);
    }

    send(data: string) {
      if (this.readyState !== 1) return;
      const [joinRef, ref, topic, event, payload] = JSON.parse(data) as [
        string | null,
        string,
        string,
        string,
        { access_token?: string; config?: { postgres_changes?: Array<{ table: string }> } },
      ];
      const reply = (response: unknown, status = 'ok') =>
        this.say(joinRef, ref, topic, 'phx_reply', { status, response });
      if (event === 'phx_join') {
        const token = payload.access_token ?? null;
        try {
          whoIs(token);
        } catch {
          return reply({ reason: 'InvalidJWTToken: Token has expired' }, 'error');
        }
        const asked = payload.config?.postgres_changes ?? [];
        const bindings = asked.map((binding, i) => ({ ...binding, id: i + 1 }));
        const listener = { topic, joinRef, token, listening: false, bindings };
        this.channels = [...this.channels.filter((c) => c.topic !== topic), listener];
        reply({ postgres_changes: bindings });
        setTimeout(() => {
          if (!this.channels.includes(listener)) return;
          listener.listening = true;
          this.say(joinRef, null, topic, 'system', {
            channel: topic.replace('realtime:', ''),
            extension: 'postgres_changes',
            message: 'Subscribed to PostgreSQL',
            status: 'ok',
          });
        }, server.listensAfter);
      } else if (event === 'phx_leave') {
        this.channels = this.channels.filter((c) => c.topic !== topic);
        reply({});
      } else if (event === 'access_token') {
        const listener = this.channels.find((c) => c.topic === topic);
        if (listener) listener.token = payload.access_token ?? null;
      } else reply({});
    }

    hear(table: string, type: string, row: Row, changed: Row) {
      for (const { topic, joinRef, token, listening, bindings } of this.channels) {
        const binding = bindings.find((b) => b.table === table);
        if (!listening || !binding) continue;
        try {
          if (!maySee(table, whoIs(token))(row)) continue;
        } catch {
          continue;
        }
        const record = type === 'DELETE' ? {} : server.told(asWritten(row), changed);
        this.say(joinRef, null, topic, 'postgres_changes', {
          ids: [binding.id],
          data: {
            schema: 'public',
            table,
            type,
            commit_timestamp: new Date().toISOString(),
            columns: Object.keys(record).map((name) => ({ name, type: 'text' })),
            record,
            old_record: { id: row.id },
            errors: null,
          },
        });
      }
    }

    listeners() {
      return this.channels.map(({ topic, token, listening }) => ({ topic, token, listening }));
    }
    closeChannels() {
      const closed = this.channels;
      this.channels = [];
      for (const { topic, joinRef } of closed) this.say(joinRef, joinRef, topic, 'phx_close', {});
    }
    lose() {
      this.readyState = 3;
      sockets = sockets.filter((s) => s !== this);
      this.channels = [];
      this.onclose?.({ code: 1006, reason: '', wasClean: false });
    }
    close() {
      this.readyState = 3;
      sockets = sockets.filter((s) => s !== this);
      setTimeout(() => this.onclose?.({ code: 1000, reason: '', wasClean: true }), 0);
    }
    private say(...message: unknown[]) {
      setTimeout(() => {
        if (this.readyState === 1) this.onmessage?.({ data: JSON.stringify(message) });
      }, 0);
    }
  }
  server.WebSocket = FakeSocket as unknown as typeof WebSocket;
  return server;
}
