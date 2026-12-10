import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { accounts, SEEDED_PASSWORD } from './accounts';

const url = () => process.env.VITE_SUPABASE_URL!;
const clientOptions = { auth: { persistSession: false, autoRefreshToken: false } };

export function anonClient(): SupabaseClient {
  return createClient(url(), process.env.VITE_SUPABASE_ANON_KEY!, clientOptions);
}

// Elevated client for test setup only, never for the behaviour under test.
export function adminClient(): SupabaseClient {
  return createClient(url(), process.env.SUPABASE_SECRET_KEY!, clientOptions);
}

export async function signedInClient(email: string, password = SEEDED_PASSWORD) {
  const client = anonClient();
  const { data, error } = await client.auth.signInWithPassword({ email, password });
  if (error) throw error;
  return { client, userId: data.user.id };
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
  details: Record<string, unknown> | null;
}

// The audit log entries by or about a user, as an admin sees them in the app.
export async function auditRowsFor(userId: string): Promise<AuditRow[]> {
  const { client } = await signedInClient(accounts.admin.email);
  const { data, error } = await client.rpc('fetch_audit_logs_page', { p_limit: 200 });
  if (error) throw error;
  return (data as AuditRow[]).filter((row) => row.user_id === userId || row.entity_id === userId);
}
