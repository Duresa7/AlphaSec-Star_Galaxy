import { useEffect, useState, useRef, useCallback, type ReactNode } from 'react';
import { isAuthRetryableFetchError, type Session } from '@supabase/supabase-js';
import {
  AuthContext,
  describeAuthError,
  getProfileFetchMode,
  shouldFetchProfileForEvent,
  startGoogleSignIn,
  syncPendingGoogleAuthSession,
  type AuthResolutionEvent,
  type GoogleSignInOptions,
  type SignUpRequest,
  type PasswordResetCompletion,
  type PasswordResetRequestOutcome,
  type ProfileFetchMode,
  type RecoveryTokenOutcome,
} from '@/contexts/authContextHelpers';
import { supabase, supabaseConfigured } from '@/lib/supabase';
import { deleteAccount as deleteAccountRequest } from '@/data/supabaseStorage';
import { forgetUnsavedWork, unsavedWork, unsavedWorkIsOf } from '@/store/unsavedWork';
import { withTimeout } from '@/utils/withTimeout';
import { clearPendingGoogleAuthIntent } from '@/utils/googleAuth';
import { logger } from '@/utils/logger';
import type { UserProfile } from '@/types';

const AUTH_OPERATION_TIMEOUT_MS = 15_000;
const INITIAL_AUTH_TIMEOUT_MS = 7_000;
const SESSION_BOOTSTRAP_TIMEOUT_MS = 4_000;
const GOOGLE_AUTH_REDIRECT_TIMEOUT_MS = 20_000;
// The auth backend's message when one address asks for another email too soon.
const PER_ADDRESS_EMAIL_INTERVAL = /only request this after/i;

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [loading, setLoading] = useState(supabaseConfigured);
  const [authResolved, setAuthResolved] = useState(!supabaseConfigured);
  const [sessionUnconfirmed, setSessionUnconfirmed] = useState(false);
  const [profileLoadingInitial, setProfileLoadingInitial] = useState(false);
  const [profileRefreshing, setProfileRefreshing] = useState(false);
  const [profileError, setProfileError] = useState<string | null>(null);
  const initialAuthResolvedRef = useRef(!supabaseConfigured);
  const sessionUserIdRef = useRef<string | null>(null);
  const resolvedProfileUserIdRef = useRef<string | null>(null);
  const profileInitialRequestsInFlightRef = useRef(0);
  const profileRefreshRequestsInFlightRef = useRef(0);
  const googleIntentSyncInFlightRef = useRef<string | null>(null);

  const fetchProfile = useCallback(async (userId: string, mode: ProfileFetchMode) => {
    if (!supabaseConfigured) return;
    if (mode === 'initial') {
      profileInitialRequestsInFlightRef.current += 1;
      setProfileLoadingInitial(true);
    } else {
      profileRefreshRequestsInFlightRef.current += 1;
      setProfileRefreshing(true);
    }
    setProfileError(null);
    try {
      const { data, error } = await supabase
        .from('profiles')
        .select('*')
        .eq('id', userId)
        .maybeSingle();

      if (error) {
        logger.error('Failed to fetch profile:', error);
        if (sessionUserIdRef.current === userId) {
          setProfileError(error.message);
        }
        return;
      }

      // Ignore stale profile results from an outdated session.
      if (sessionUserIdRef.current !== userId) {
        return;
      }
      // An empty answer says nothing about someone who is known. The server guards their rights.
      setProfile((known) => (data as UserProfile | null) ?? (known?.id === userId ? known : null));
      resolvedProfileUserIdRef.current = userId;
      setProfileError(null);
    } catch (error) {
      logger.error('Failed to fetch profile:', error);
      if (sessionUserIdRef.current === userId) {
        setProfileError(error instanceof Error ? error.message : 'Unable to refresh profile.');
      }
    } finally {
      if (mode === 'initial') {
        profileInitialRequestsInFlightRef.current = Math.max(
          0,
          profileInitialRequestsInFlightRef.current - 1,
        );
        if (profileInitialRequestsInFlightRef.current === 0) {
          setProfileLoadingInitial(false);
        }
      } else {
        profileRefreshRequestsInFlightRef.current = Math.max(
          0,
          profileRefreshRequestsInFlightRef.current - 1,
        );
        if (profileRefreshRequestsInFlightRef.current === 0) {
          setProfileRefreshing(false);
        }
      }
    }
  }, []);

  /** Someone else has neither the rights nor the unsaved work of whoever was here before. */
  const recognize = useCallback((userId: string) => {
    if (sessionUserIdRef.current !== userId) setProfile(null);
    sessionUserIdRef.current = userId;
    unsavedWorkIsOf(userId);
  }, []);

  const refreshProfile = useCallback(async () => {
    if (session?.user?.id) {
      const mode = resolvedProfileUserIdRef.current === session.user.id ? 'background' : 'initial';
      await fetchProfile(session.user.id, mode);
    }
  }, [session, fetchProfile]);

  const finalizePendingGoogleAuth = useCallback(
    async (newSession: Session | null) => {
      const userId = newSession?.user?.id ?? null;
      if (!userId || googleIntentSyncInFlightRef.current === userId) {
        return;
      }

      googleIntentSyncInFlightRef.current = userId;

      try {
        await syncPendingGoogleAuthSession({
          session: newSession,
          supabaseConfigured,
          supabase,
          resolvedProfileUserId: resolvedProfileUserIdRef.current,
          fetchProfile,
          authOperationTimeoutMs: AUTH_OPERATION_TIMEOUT_MS,
          logger,
        });
      } finally {
        googleIntentSyncInFlightRef.current = null;
      }
    },
    [fetchProfile],
  );

  useEffect(() => {
    if (!supabaseConfigured) return;

    initialAuthResolvedRef.current = false;

    const resolveAuthState = (newSession: Session | null, event: AuthResolutionEvent) => {
      const previousSessionUserId = sessionUserIdRef.current;
      const nextSessionUserId = newSession?.user?.id ?? null;
      setSession(newSession);
      setSessionUnconfirmed(false);

      if (nextSessionUserId) {
        recognize(nextSessionUserId);
        const profileFetchMode = getProfileFetchMode({
          previousSessionUserId,
          nextSessionUserId,
          resolvedProfileUserId: resolvedProfileUserIdRef.current,
        });
        if (profileFetchMode && shouldFetchProfileForEvent(event, profileFetchMode)) {
          void fetchProfile(nextSessionUserId, profileFetchMode);
        }
        void finalizePendingGoogleAuth(newSession);
      } else {
        // The session ran out, or another tab signed out. Unsaved work waits for its owner.
        sessionUserIdRef.current = null;
        resolvedProfileUserIdRef.current = null;
        setProfile(null);
        setProfileLoadingInitial(false);
        setProfileRefreshing(false);
        setProfileError(null);
      }

      if (!initialAuthResolvedRef.current) {
        initialAuthResolvedRef.current = true;
        setLoading(false);
        setAuthResolved(true);
      }
    };

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, newSession) => {
      // It also starts without a session when renewing one failed. `readSession` can tell.
      if (!newSession && event === 'INITIAL_SESSION') void readSession();
      else resolveAuthState(newSession, event);
    });

    /** A session that could not be renewed is not the same as none. It comes back by itself. */
    const readSession = () =>
      withTimeout(
        supabase.auth.getSession(),
        SESSION_BOOTSTRAP_TIMEOUT_MS,
        'Session bootstrap timed out.',
      )
        .then(({ data, error }) => {
          if (data.session || !isAuthRetryableFetchError(error)) {
            resolveAuthState(data.session ?? null, 'MANUAL');
          } else if (!sessionUserIdRef.current) setSessionUnconfirmed(true);
        })
        .catch(() => {
          if (!sessionUserIdRef.current) setSessionUnconfirmed(true);
        });
    void readSession();

    const timeout = window.setTimeout(() => {
      if (!initialAuthResolvedRef.current) {
        initialAuthResolvedRef.current = true;
        setLoading(false);
        setAuthResolved(true);
      }
    }, INITIAL_AUTH_TIMEOUT_MS);

    return () => {
      subscription.unsubscribe();
      window.clearTimeout(timeout);
    };
  }, [fetchProfile, finalizePendingGoogleAuth, recognize]);

  useEffect(() => {
    if (!supabaseConfigured || !session?.user?.id) return;
    // Nobody looks at a hidden tab. What it missed, such as a lost role, is read on return.
    const refreshIfVisible = () => {
      if (!document.hidden) void fetchProfile(session.user.id, 'background');
    };
    const interval = setInterval(refreshIfVisible, 60_000);
    document.addEventListener('visibilitychange', refreshIfVisible);
    return () => {
      clearInterval(interval);
      document.removeEventListener('visibilitychange', refreshIfVisible);
    };
  }, [session, fetchProfile]);

  const signUp = useCallback(
    async ({ email, password, displayName, galaxyMapRequested, captchaToken }: SignUpRequest) => {
      if (!supabaseConfigured) return { error: 'Supabase is not configured' };
      try {
        const { error } = await withTimeout(
          supabase.auth.signUp({
            email,
            password,
            options: {
              data: {
                display_name: displayName,
                galaxy_map_requested: galaxyMapRequested ?? false,
              },
              captchaToken,
            },
          }),
          AUTH_OPERATION_TIMEOUT_MS,
          'Sign-up timed out. Please try again.',
        );
        if (error) return { error: describeAuthError(error) };
        return { error: null };
      } catch (error) {
        return {
          error: error instanceof Error ? error.message : 'Unable to sign up. Please try again.',
        };
      }
    },
    [],
  );

  const signIn = useCallback(
    async (email: string, password: string, captchaToken?: string) => {
      if (!supabaseConfigured) return { error: 'Supabase is not configured' };
      try {
        const { data, error } = await withTimeout(
          supabase.auth.signInWithPassword({ email, password, options: { captchaToken } }),
          AUTH_OPERATION_TIMEOUT_MS,
          'Sign-in timed out. Please try again.',
        );
        if (error) return { error: describeAuthError(error) };

        if (data.session) {
          setSession(data.session);
          if (data.session.user?.id) {
            recognize(data.session.user.id);
            const mode =
              resolvedProfileUserIdRef.current === data.session.user.id ? 'background' : 'initial';
            void fetchProfile(data.session.user.id, mode);
          }
        }
        setLoading(false);
        setAuthResolved(true);
        return { error: null };
      } catch (error) {
        return {
          error: error instanceof Error ? error.message : 'Unable to sign in. Please try again.',
        };
      }
    },
    [fetchProfile, recognize],
  );

  const signInWithGoogle = useCallback(async (options: GoogleSignInOptions) => {
    return startGoogleSignIn({
      options,
      supabaseConfigured,
      supabase,
      redirectTimeoutMs: GOOGLE_AUTH_REDIRECT_TIMEOUT_MS,
    });
  }, []);

  const signOut = useCallback(async () => {
    const lost = unsavedWork();
    if (lost && !window.confirm(`Sign out without saving? ${lost}`)) {
      return;
    }
    forgetUnsavedWork();
    setSession(null);
    setProfile(null);
    setLoading(false);
    setAuthResolved(true);
    setProfileLoadingInitial(false);
    setProfileRefreshing(false);
    setProfileError(null);
    resolvedProfileUserIdRef.current = null;
    sessionUserIdRef.current = null;
    clearPendingGoogleAuthIntent();
    if (!supabaseConfigured) return;

    try {
      const { error } = await withTimeout(
        supabase.auth.signOut({ scope: 'local' }),
        AUTH_OPERATION_TIMEOUT_MS,
        'Sign-out timed out. Local session has been cleared.',
      );
      if (error) {
        logger.error('Failed to sign out from Supabase:', error);
      }
    } catch (error) {
      logger.error('Failed to sign out from Supabase:', error);
    }
  }, []);

  const updateEmail = useCallback(async (newEmail: string) => {
    if (!supabaseConfigured) return { error: 'Supabase is not configured' };
    try {
      const { error } = await withTimeout(
        supabase.auth.updateUser({ email: newEmail }),
        AUTH_OPERATION_TIMEOUT_MS,
        'Email update timed out. Please try again.',
      );
      if (error) return { error: error.message };
      return { error: null };
    } catch (error) {
      return {
        error: error instanceof Error ? error.message : 'Unable to update email. Please try again.',
      };
    }
  }, []);

  const updatePassword = useCallback(async (newPassword: string, currentPassword: string) => {
    if (!supabaseConfigured) return { error: 'Supabase is not configured' };
    try {
      const { error } = await withTimeout(
        supabase.auth.updateUser({ password: newPassword, current_password: currentPassword }),
        AUTH_OPERATION_TIMEOUT_MS,
        'Password update timed out. Please try again.',
      );
      if (error) return { error: describeAuthError(error) };
      return { error: null };
    } catch (error) {
      return {
        error:
          error instanceof Error ? error.message : 'Unable to update password. Please try again.',
      };
    }
  }, []);

  const requestPasswordReset = useCallback(
    async (email: string, captchaToken?: string): Promise<PasswordResetRequestOutcome> => {
      if (!supabaseConfigured) return { status: 'failed', error: 'Supabase is not configured' };
      try {
        const { error } = await withTimeout(
          supabase.auth.resetPasswordForEmail(email, { captchaToken }),
          AUTH_OPERATION_TIMEOUT_MS,
          'Sending the reset email timed out. Please try again.',
        );
        if (!error) return { status: 'sent' };
        if (error.code === 'over_email_send_rate_limit') {
          // A quick repeat is refused only for addresses with an account; the first email is on its way.
          if (PER_ADDRESS_EMAIL_INTERVAL.test(error.message)) return { status: 'sent' };
          return { status: 'rate_limited' };
        }
        return { status: 'failed', error: describeAuthError(error) };
      } catch (error) {
        return {
          status: 'failed',
          error: error instanceof Error ? error.message : 'Unable to send the reset email.',
        };
      }
    },
    [],
  );

  const verifyRecoveryToken = useCallback(
    async (tokenHash: string): Promise<RecoveryTokenOutcome> => {
      if (!supabaseConfigured) return { status: 'failed', error: 'Supabase is not configured' };
      try {
        const { error } = await withTimeout(
          supabase.auth.verifyOtp({ token_hash: tokenHash, type: 'recovery' }),
          AUTH_OPERATION_TIMEOUT_MS,
          'Checking the reset link timed out. Please try again.',
        );
        if (!error) return { status: 'verified' };
        if (error.code === 'otp_expired') return { status: 'expired' };
        return {
          status: 'failed',
          error: "We couldn't check your reset link. Check your connection and try again.",
        };
      } catch (error) {
        return {
          status: 'failed',
          error: error instanceof Error ? error.message : 'Unable to check the reset link.',
        };
      }
    },
    [],
  );

  const completePasswordReset = useCallback(
    async (newPassword: string): Promise<PasswordResetCompletion> => {
      if (!supabaseConfigured) return { error: 'Supabase is not configured' };
      try {
        const { error } = await withTimeout(
          supabase.auth.updateUser({ password: newPassword }),
          AUTH_OPERATION_TIMEOUT_MS,
          'Password update timed out. Please try again.',
        );
        if (error) return { error: describeAuthError(error) };
      } catch (error) {
        return {
          error:
            error instanceof Error ? error.message : 'Unable to reset password. Please try again.',
        };
      }

      try {
        const { error } = await withTimeout(
          supabase.auth.signOut({ scope: 'others' }),
          AUTH_OPERATION_TIMEOUT_MS,
          'Signing out other devices timed out.',
        );
        if (error) throw error;
        return { error: null, otherSessionsSignedOut: true };
      } catch (error) {
        logger.error('Failed to sign out other sessions:', error);
        return { error: null, otherSessionsSignedOut: false };
      }
    },
    [],
  );

  const deleteAccount = useCallback(async () => {
    if (!supabaseConfigured) return { error: 'Supabase is not configured' };
    if (!session?.access_token) return { error: 'Not authenticated' };
    const result = await deleteAccountRequest();
    if (!result.error) {
      forgetUnsavedWork();
      setSession(null);
      setProfile(null);
      setLoading(false);
      setAuthResolved(true);
      setProfileLoadingInitial(false);
      setProfileRefreshing(false);
      setProfileError(null);
      resolvedProfileUserIdRef.current = null;
      sessionUserIdRef.current = null;
      try {
        await supabase.auth.signOut({ scope: 'local' });
      } catch {
        /* best-effort */
      }
    }
    return result;
  }, [session]);

  return (
    <AuthContext.Provider
      value={{
        session,
        profile,
        loading,
        authResolved,
        sessionUnconfirmed,
        profileLoadingInitial,
        profileRefreshing,
        profileError,
        supabaseConfigured,
        signUp,
        signIn,
        signInWithGoogle,
        signOut,
        refreshProfile,
        updateEmail,
        updatePassword,
        requestPasswordReset,
        verifyRecoveryToken,
        completePasswordReset,
        deleteAccount,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}
