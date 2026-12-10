import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { UserRole } from '../../src/types';
import { accounts, SEEDED_PASSWORD } from './accounts';

const url = () => process.env.VITE_SUPABASE_URL!;

// The token Cloudflare's Turnstile test widget hands out; the local stack's test secret accepts it.
export const TEST_CAPTCHA_TOKEN = 'XXXX.DUMMY.TOKEN.XXXX';
const clientOptions = { auth: { persistSession: false, autoRefreshToken: false } };

export function anonClient(): SupabaseClient {
  return createClient(url(), process.env.VITE_SUPABASE_ANON_KEY!, clientOptions);
}

// Elevated client for test setup only, never for the behaviour under test.
function adminClient(): SupabaseClient {
  return createClient(url(), process.env.SUPABASE_SECRET_KEY!, clientOptions);
}

export async function signedInClient(email: string, password = SEEDED_PASSWORD) {
  const client = anonClient();
  const { error } = await client.auth.signInWithPassword({
    email,
    password,
    options: { captchaToken: TEST_CAPTCHA_TOKEN },
  });
  if (error) throw error;
  return client;
}

export interface TestMember {
  id: string;
  email: string;
  password: string;
  displayName: string;
}

// A confirmed member of their own, so a test can change their password freely.
export async function createMember(): Promise<TestMember> {
  const unique = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const member = {
    email: `member-${unique}@example.com`,
    password: SEEDED_PASSWORD,
    displayName: `Member ${unique}`,
  };
  const { data, error } = await adminClient().auth.admin.createUser({
    email: member.email,
    password: member.password,
    email_confirm: true,
    user_metadata: { display_name: member.displayName },
  });
  if (error) throw error;
  return { id: data.user.id, ...member };
}

export interface AuditRow {
  user_id: string;
  action: string;
  entity_id: string;
}

// The audit log entries by or about a user, as an admin sees them in the app.
export async function auditRowsFor(userId: string): Promise<AuditRow[]> {
  const client = await signedInClient(accounts.admin.email);
  const { data, error } = await client.rpc('fetch_audit_logs_page', { p_limit: 100 });
  if (error) throw error;
  return (data as AuditRow[]).filter((row) => row.user_id === userId || row.entity_id === userId);
}

export async function createMemberWithRole(role: UserRole): Promise<TestMember> {
  const member = await createMember();
  if (role !== 'user') {
    const bossman = await signedInClient(accounts.bossman.email);
    const { error } = await bossman.rpc('set_user_role', { p_user_id: member.id, p_role: role });
    if (error) throw error;
  }
  return member;
}

export async function accessTokenFor(email: string, password = SEEDED_PASSWORD): Promise<string> {
  const client = await signedInClient(email, password);
  const { data } = await client.auth.getSession();
  return data.session!.access_token;
}
