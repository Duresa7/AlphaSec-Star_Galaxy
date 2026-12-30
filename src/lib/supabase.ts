import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { membersOnly } from '@/lib/membersOnly';
import { steadySession } from '@/lib/steadySession';
import { logger } from '@/utils/logger';

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY;
const persistSession = import.meta.env.VITE_SUPABASE_PERSIST_SESSION !== 'false';

export const supabaseConfigured = !!(supabaseUrl && supabaseAnonKey);

if (!supabaseConfigured) {
  logger.warn(
    '[Supabase] Missing VITE_SUPABASE_URL or VITE_SUPABASE_ANON_KEY. Auth and cloud persistence are disabled. Copy .env.example to .env and fill in your credentials.',
  );
}
export const supabase: SupabaseClient = supabaseConfigured
  ? createClient(supabaseUrl!, supabaseAnonKey!, {
      auth: {
        persistSession,
        autoRefreshToken: true,
        detectSessionInUrl: true,
        flowType: 'pkce',
      },
      global: {
        fetch: membersOnly(
          supabaseAnonKey!,
          steadySession((input, init) => fetch(input, init)),
          () => supabase.auth.refreshSession(),
        ),
      },
    })
  : (null as unknown as SupabaseClient);
