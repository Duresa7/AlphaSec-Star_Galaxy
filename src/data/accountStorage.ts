import { supabase, supabaseConfigured } from '@/lib/supabase';
import { logger } from '@/utils/logger';
import type { SelfServiceAuditAction } from '@/types';

export async function deleteAccount(): Promise<{ error: string | null }> {
  if (!supabaseConfigured) return { error: 'Supabase not configured' };
  try {
    const { error } = await supabase.functions.invoke('delete-account', {
      method: 'POST',
    });
    if (error) {
      return { error: error.message || 'Delete failed' };
    }
    return { error: null };
  } catch (err) {
    return {
      error: err instanceof Error ? err.message : 'Failed to delete account',
    };
  }
}

export async function updateDisplayName(
  userId: string,
  displayName: string,
): Promise<{ error: string | null }> {
  if (!supabaseConfigured) return { error: 'Supabase not configured' };
  const { error } = await supabase
    .from('profiles')
    .update({ display_name: displayName })
    .eq('id', userId);

  if (error) return { error: error.message };
  return { error: null };
}

export async function logOwnAction(
  action: SelfServiceAuditAction,
  details?: Record<string, unknown>,
): Promise<void> {
  if (!supabaseConfigured) return;
  const { error } = await supabase.rpc('log_own_action', {
    p_action: action,
    p_details: action === 'email_changed' ? null : (details ?? null),
  });
  if (error) logger.error('Failed to log audit action:', error);
}
