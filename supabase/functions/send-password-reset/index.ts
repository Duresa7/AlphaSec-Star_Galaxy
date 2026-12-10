import 'jsr:@supabase/functions-js/edge-runtime.d.ts';
import { createClient } from 'jsr:@supabase/supabase-js@2';

const DEFAULT_ALLOWED_ORIGINS = ['https://alphasecunited.com', 'https://www.alphasecunited.com'];
const CORS_ALLOWED_HEADERS = 'authorization, x-client-info, apikey, content-type';
const CORS_ALLOWED_METHODS = 'POST, OPTIONS';
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
// The auth backend's message when one address asks for another email too soon.
const PER_ADDRESS_EMAIL_INTERVAL = /only request this after/i;

function parseAllowedOrigins(raw: string | undefined): string[] {
  if (!raw) return DEFAULT_ALLOWED_ORIGINS;
  const parsed = raw
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);
  return parsed.length > 0 ? parsed : DEFAULT_ALLOWED_ORIGINS;
}

const ALLOWED_ORIGINS = parseAllowedOrigins(Deno.env.get('ALLOWED_ORIGINS'));

function isAllowedOrigin(origin: string | null): origin is string {
  return !!origin && ALLOWED_ORIGINS.includes(origin);
}

function buildCorsHeaders(origin: string | null): Headers {
  const headers = new Headers({
    'Access-Control-Allow-Headers': CORS_ALLOWED_HEADERS,
    'Access-Control-Allow-Methods': CORS_ALLOWED_METHODS,
    Vary: 'Origin',
  });

  if (isAllowedOrigin(origin)) {
    headers.set('Access-Control-Allow-Origin', origin);
  }

  return headers;
}

function jsonResponse(origin: string | null, status: number, body: unknown): Response {
  const headers = buildCorsHeaders(origin);
  headers.set('Content-Type', 'application/json');
  return new Response(JSON.stringify(body), { status, headers });
}

// Same rules as role changes: an admin may manage members and galaxy members, a bossman anyone.
function canManage(actorRole: string, targetRole: string): boolean {
  if (actorRole === 'bossman') return true;
  return actorRole === 'admin' && (targetRole === 'user' || targetRole === 'galaxy_user');
}

Deno.serve(async (req: Request) => {
  const origin = req.headers.get('origin');

  if (!isAllowedOrigin(origin)) {
    return jsonResponse(origin, 403, { error: 'Origin not allowed' });
  }

  if (req.method === 'OPTIONS') {
    return new Response('ok', { status: 200, headers: buildCorsHeaders(origin) });
  }

  if (req.method !== 'POST') {
    return jsonResponse(origin, 405, { error: 'Method not allowed' });
  }

  try {
    const authHeader = req.headers.get('Authorization');
    if (!authHeader) {
      return jsonResponse(origin, 401, { error: 'Missing authorization header' });
    }

    const supabaseUrl = Deno.env.get('SUPABASE_URL');
    const supabasePublishableKey = Deno.env.get('EDGE_PUBLISHABLE_KEY');
    const supabaseSecretKey = Deno.env.get('EDGE_SECRET_KEY');

    if (!supabaseUrl || !supabasePublishableKey || !supabaseSecretKey) {
      return jsonResponse(origin, 500, {
        error: 'Missing required Supabase environment variables',
      });
    }

    const token = authHeader.replace(/^Bearer\s+/i, '');

    const userClient = createClient(supabaseUrl, supabasePublishableKey, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    });

    const {
      data: { user: caller },
      error: callerError,
    } = await userClient.auth.getUser(token);

    if (callerError || !caller) {
      return jsonResponse(origin, 401, { error: 'Invalid or expired token' });
    }

    const body = await req.json().catch(() => null);
    const targetId = typeof body?.userId === 'string' ? body.userId : '';
    if (!UUID_PATTERN.test(targetId)) {
      return jsonResponse(origin, 400, { error: 'A valid userId is required' });
    }

    if (targetId === caller.id) {
      return jsonResponse(origin, 403, {
        error: 'Use "Forgot password?" to reset your own password.',
      });
    }

    const adminClient = createClient(supabaseUrl, supabaseSecretKey, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    });

    const { data: profiles, error: profilesError } = await adminClient
      .from('profiles')
      .select('id, role, display_name')
      .in('id', [caller.id, targetId]);

    if (profilesError) {
      console.error('Failed to load profiles:', profilesError.message);
      return jsonResponse(origin, 500, { error: 'Failed to send the reset email.' });
    }

    const callerProfile = profiles.find((profile) => profile.id === caller.id);
    const targetProfile = profiles.find((profile) => profile.id === targetId);

    if (!callerProfile || !targetProfile || !canManage(callerProfile.role, targetProfile.role)) {
      return jsonResponse(origin, 403, {
        error: "You don't have permission to send a reset email to this account.",
      });
    }

    const { data: targetAuth, error: targetError } =
      await adminClient.auth.admin.getUserById(targetId);

    if (targetError || !targetAuth.user?.email) {
      console.error('Failed to load target account:', targetError?.message ?? 'no email');
      return jsonResponse(origin, 500, { error: 'Failed to send the reset email.' });
    }

    const hasPassword = (targetAuth.user.identities ?? []).some(
      (identity) => identity.provider === 'email',
    );
    if (!hasPassword) {
      return jsonResponse(origin, 409, {
        error: 'This member signs in with Google only, so there is no password to reset.',
      });
    }

    const { error: sendError } = await adminClient.auth.resetPasswordForEmail(
      targetAuth.user.email,
    );

    if (sendError) {
      if (sendError.code === 'over_email_send_rate_limit') {
        return jsonResponse(origin, 429, {
          error: PER_ADDRESS_EMAIL_INTERVAL.test(sendError.message)
            ? 'A reset email was sent to this member moments ago. Try again in a minute.'
            : 'Too many emails have been sent recently. Try again later.',
        });
      }
      console.error('Failed to send reset email:', sendError.message);
      return jsonResponse(origin, 500, { error: 'Failed to send the reset email.' });
    }

    const { error: auditError } = await adminClient.from('audit_logs').insert({
      user_id: caller.id,
      action: 'password_reset_sent',
      entity_type: 'user',
      entity_id: targetId,
      entity_name: targetProfile.display_name,
    });

    if (auditError) {
      console.error('Failed to record password_reset_sent:', auditError.message);
      return jsonResponse(origin, 500, {
        error: 'The reset email was sent, but it could not be recorded in the audit log.',
      });
    }

    return jsonResponse(origin, 200, { success: true });
  } catch (err) {
    console.error('Unexpected error in send-password-reset:', err);
    return jsonResponse(origin, 500, {
      error: 'An unexpected error occurred. Please try again or contact support.',
    });
  }
});
