import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { extname, join, resolve } from 'node:path';
import { createServer } from 'node:http';
import { randomBytes } from 'node:crypto';
import EmbeddedPostgres from 'embedded-postgres';
import pg from 'pg';
import inquiry from '../api/inquiry.js';
import admin from '../api/admin/inquiries.js';
import config from '../api/site-config.js';

export const staffIds = {
  admin: '11111111-1111-4111-8111-111111111111',
  staff: '22222222-2222-4222-8222-222222222222',
  stranger: '33333333-3333-4333-8333-333333333333'
};
const sqlRoles = `
  create role anon; create role authenticated; create role service_role bypassrls;
  create schema auth;
  create table auth.users(id uuid primary key);
  create function auth.uid() returns uuid language sql stable as
  $$select nullif(current_setting('request.jwt.claim.sub', true),'')::uuid$$;
  grant usage on schema auth to authenticated;
`;
const rpcNames = new Set(['aurix_limit','aurix_submit','aurix_staff_role','aurix_summary',
  'aurix_list','aurix_edit','aurix_mail_claim','aurix_mail_result']);
const tables = new Set(['inquiries','inquiry_activities','inquiry_staff']);

async function listen(handler) {
  const server = createServer(handler);
  await new Promise((resolve, reject) => server.once('error', reject).listen(0, '127.0.0.1', resolve));
  return server;
}

export async function fixture() {
  const temporary = await mkdtemp(join(tmpdir(), 'aurix-test-'));
  const reserved = await listen();
  const port = reserved.address().port;
  await new Promise(resolve => reserved.close(resolve));
  const password = randomBytes(20).toString('hex');
  const postgres = new EmbeddedPostgres({
    databaseDir: join(temporary, 'postgres'), user: 'postgres', password, port,
    persistent: true, autoRehydrateSymlinks: true, onLog() {}
  });
  const pool = new pg.Pool({ user: 'postgres', password, port, host: '127.0.0.1', max: 20 });
  const actualFetch = globalThis.fetch;
  let server;
  async function close() {
    globalThis.fetch = actualFetch;
    if (server) await new Promise(resolve => server.close(resolve));
    await pool.end();
    await postgres.stop().catch(() => {});
    await rm(temporary, { recursive: true, force: true });
  }
  try {
    await postgres.initialise();
    await postgres.start();
    await pool.query(sqlRoles);
    const directory = 'supabase/migrations';
    const migrations = (await readdir(directory)).filter(name => name.endsWith('.sql')).sort();
    for (let pass = 0; pass < 2; pass++) {
      for (const name of migrations) await pool.query(await readFile(join(directory, name), 'utf8'));
    }
    for (const [role, id] of Object.entries(staffIds)) {
      await pool.query('insert into auth.users(id) values($1)', [id]);
      if (role !== 'stranger') await pool.query('insert into public.inquiry_staff(user_id,display_name,role) values($1,$2,$2)', [id, role]);
    }
  } catch (error) {
    await close();
    throw error;
  }

  async function queryAs(role, uid, sql, args = []) {
    const client = await pool.connect();
    try {
      await client.query('begin');
      if (!['anon', 'authenticated', 'service_role'].includes(role)) throw Error('Bad fixture role');
      await client.query('set local role ' + role);
      await client.query("select set_config('request.jwt.claim.sub',$1,true)", [uid || '']);
      const result = await client.query(sql, args);
      await client.query('commit');
      return result.rows;
    } catch (error) {
      await client.query('rollback');
      throw error;
    } finally { client.release(); }
  }

  Object.assign(process.env, {
    SUPABASE_URL: 'https://supabase.example.invalid', SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_fixture',
    SUPABASE_SERVICE_ROLE_KEY: 'sb_secret_fixture', INQUIRY_SECURITY_SECRET: randomBytes(36).toString('hex'),
    INQUIRY_MODE: 'production', RESEND_API_KEY: 'fixture-only', INQUIRY_FROM_EMAIL: 'test@example.invalid',
    INQUIRY_TO_EMAIL: 'admin@example.invalid', GA4_MEASUREMENT_ID: 'G-TESTONLY'
  });
  const provider = { databaseDown: false, failedRecipients: new Set(), mails: new Map() };
  globalThis.fetch = async (input, init = {}) => {
    const url = new URL(input);
    if (url.hostname === 'api.resend.com') {
      const mail = JSON.parse(init.body);
      if (provider.failedRecipients.has(mail.to[0])) return new Response('', { status: 500 });
      provider.mails.set(init.headers['Idempotency-Key'], mail);
      return Response.json({ id: 'fixture' });
    }
    if (url.hostname !== 'supabase.example.invalid') return actualFetch(input, init);
    if (provider.databaseDown) return new Response('', { status: 503 });
    const actor = init.headers.Authorization?.replace('Bearer fixture-', '');
    const uid = staffIds[actor];
    const role = init.headers.apikey === 'sb_secret_fixture' ? 'service_role' : uid ? 'authenticated' : 'anon';
    const body = init.body ? JSON.parse(init.body) : {};
    if (url.pathname.endsWith('/token')) {
      const actor = body.email.split('@')[0];
      return staffIds[actor] && body.password === 'fixture-password'
        ? Response.json({ access_token: 'fixture-' + actor, expires_in: 3600 })
        : Response.json({}, { status: 400 });
    }
    if (url.pathname.endsWith('/auth/v1/user')) return uid ? Response.json({ id: uid }) : Response.json({}, { status: 401 });
    try {
      const name = url.pathname.split('/').at(-1);
      if (rpcNames.has(name)) {
        const args = Object.values(body);
        const placeholders = Object.keys(body).map((key, index) => `${key} => $${index + 1}`).join(', ');
        const rows = await queryAs(role, uid, `select public.${name}(${placeholders}) as value`, args);
        const value = name === 'aurix_list' ? rows.map(row => row.value) : rows[0]?.value ?? null;
        return Response.json(value);
      }
      if (tables.has(name)) {
        const id = url.searchParams.get('id') || url.searchParams.get('inquiry_id');
        const column = name === 'inquiries' ? 'id' : 'inquiry_id';
        const rows = await queryAs(role, uid, `select to_jsonb(t) as value from public.${name} t${id ? ` where ${column} = $1` : ''}`,
          id ? [id.slice(3)] : []);
        return Response.json(rows.map(row => row.value));
      }
    } catch (error) {
      return Response.json({ code: error.code }, { status: error.code === '42501' ? 403 : 400 });
    }
    return new Response('', { status: 404 });
  };
  const root = resolve('.');
  const routes = { '/api/inquiry': inquiry, '/api/admin/inquiries': admin, '/api/site-config': config };
  const mime = { '.js': 'text/javascript', '.html': 'text/html; charset=utf-8', '.css': 'text/css',
    '.webp': 'image/webp', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.xml': 'application/xml', '.txt': 'text/plain' };
  server = await listen(async (req, res) => {
    const { pathname } = new URL(req.url, 'http://localhost');
    const handler = routes[pathname];
    if (handler) {
      res.status = code => { res.statusCode = code; return res; };
      res.json = value => { res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify(value)); };
      res.send = value => res.end(value);
      await handler(req, res);
      return;
    }
    const route = pathname === '/' ? '/index.html' : extname(pathname) ? pathname : pathname + '.html';
    try {
      const body = await readFile(join(root, route));
      res.setHeader('Content-Type', mime[extname(route)] || 'application/octet-stream');
      res.end(body);
    } catch {
      res.writeHead(404).end(await readFile('404.html'));
    }
  });
  const origin = 'http://localhost:' + server.address().port;
  async function post(path, body, token) {
    return actualFetch(origin + path, {
      method: 'POST', headers: { Origin: origin, 'Content-Type': 'application/json',
        ...(token ? { Cookie: '__Host-aurix_staff=' + token } : {}) }, body: JSON.stringify(body)
    });
  }
  return { origin, pool, post, provider, queryAs, close };
}
