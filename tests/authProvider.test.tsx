import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useState } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => {
  const state = {
    authCallback: null as ((event: string, session: unknown) => void) | null,
    getSessionResult: Promise.resolve({ data: { session: null } }),
    signInResult: Promise.resolve({ data: { session: null }, error: null }),
    signOutResult: Promise.resolve({ error: null }),
    profileResponses: new Map<
      string,
      Promise<{ data: unknown; error: unknown }> | { data: unknown; error: unknown }
    >(),
  };

  const subscription = {
    unsubscribe: vi.fn(),
  };

  const profileMaybeSingle = vi.fn((userId: string) => {
    const response = state.profileResponses.get(userId);
    if (response instanceof Promise) {
      return response;
    }
    return Promise.resolve(response ?? { data: null, error: null });
  });

  return {
    state,
    subscription,
    profileMaybeSingle,
    onAuthStateChange: vi.fn((callback: (event: string, session: unknown) => void) => {
      state.authCallback = callback;
      return { data: { subscription } };
    }),
    getSession: vi.fn(() => state.getSessionResult),
    signInWithPassword: vi.fn(() => state.signInResult),
    signOut: vi.fn(() => state.signOutResult),
    signUp: vi.fn(async () => ({ error: null })),
    resetPasswordForEmail: vi.fn(
      async (): Promise<{ error: { code: string; message: string } | null }> => ({ error: null }),
    ),
    verifyOtp: vi.fn(async (): Promise<{ error: { code: string; message: string } | null }> => ({
      error: null,
    })),
    updateUser: vi.fn(async (): Promise<{ error: { code: string; message: string } | null }> => ({
      error: null,
    })),
    from: vi.fn((table: string) => {
      if (table !== 'profiles') {
        throw new Error(`Unexpected table: ${table}`);
      }

      return {
        select: vi.fn(() => ({
          eq: vi.fn((_field: string, userId: string) => ({
            maybeSingle: vi.fn(() => profileMaybeSingle(userId)),
          })),
        })),
      };
    }),
    deleteAccountRequest: vi.fn(async (): Promise<{ error: string | null }> => ({ error: null })),
    clearPendingGoogleAuthIntent: vi.fn(),
    syncPendingGoogleAuthSession: vi.fn(async () => {}),
    startGoogleSignIn: vi.fn(async () => ({ error: null })),
    logger: {
      error: vi.fn(),
      warn: vi.fn(),
    },
  };
});

vi.mock('@/lib/supabase', () => ({
  supabaseConfigured: true,
  supabase: {
    from: mocks.from,
    auth: {
      onAuthStateChange: mocks.onAuthStateChange,
      getSession: mocks.getSession,
      signInWithPassword: mocks.signInWithPassword,
      signOut: mocks.signOut,
      signUp: mocks.signUp,
      updateUser: mocks.updateUser,
      resetPasswordForEmail: mocks.resetPasswordForEmail,
      verifyOtp: mocks.verifyOtp,
    },
  },
}));

vi.mock('@/data/accountStorage', () => ({
  deleteAccount: mocks.deleteAccountRequest,
}));

vi.mock('@/utils/googleAuth', async () => {
  const actual = await vi.importActual<typeof import('@/utils/googleAuth')>('@/utils/googleAuth');
  return {
    ...actual,
    clearPendingGoogleAuthIntent: mocks.clearPendingGoogleAuthIntent,
  };
});

vi.mock('@/contexts/authContextHelpers', async () => {
  const actual = await vi.importActual<typeof import('@/contexts/authContextHelpers')>(
    '@/contexts/authContextHelpers',
  );
  return {
    ...actual,
    syncPendingGoogleAuthSession: mocks.syncPendingGoogleAuthSession,
    startGoogleSignIn: mocks.startGoogleSignIn,
  };
});

vi.mock('@/utils/logger', () => ({
  logger: mocks.logger,
}));

import { AuthProvider } from '@/contexts/AuthContext';
import { useAuth } from '@/hooks/useAuth';

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function session(userId: string) {
  return {
    access_token: `${userId}-token`,
    user: { id: userId },
  } as never;
}

function Probe() {
  const auth = useAuth();
  const [result, setResult] = useState('');

  return (
    <div>
      <div data-testid="session">{auth.session?.user?.id ?? 'none'}</div>
      <div data-testid="profile">{auth.profile?.display_name ?? 'none'}</div>
      <div data-testid="loading">{String(auth.loading)}</div>
      <div data-testid="resolved">{String(auth.authResolved)}</div>
      <button onClick={() => void auth.signIn('user@example.com', 'password')}>sign-in</button>
      <button onClick={() => void auth.signOut()}>sign-out</button>
      <button
        onClick={() =>
          void auth
            .updatePassword('NewPassw0rd!', 'OldPassw0rd!')
            .then(({ error }) => setResult(error ?? 'ok'))
        }
      >
        update-password
      </button>
      <button
        onClick={() =>
          void auth
            .requestPasswordReset('member@example.com')
            .then((outcome) => setResult(outcome.status))
        }
      >
        request-reset
      </button>
      <button
        onClick={() =>
          void auth
            .verifyRecoveryToken('token-hash')
            .then((outcome) =>
              setResult(outcome.status === 'failed' ? outcome.error : outcome.status),
            )
        }
      >
        verify-recovery
      </button>
      <button
        onClick={() =>
          void auth
            .completePasswordReset('NewPassw0rd!')
            .then((outcome) =>
              setResult(
                outcome.error ?? `ok, others signed out: ${outcome.otherSessionsSignedOut}`,
              ),
            )
        }
      >
        complete-reset
      </button>
      <button
        onClick={() =>
          void auth
            .signIn('user@example.com', 'password', 'captcha-token')
            .then(({ error }) => setResult(error ?? 'ok'))
        }
      >
        sign-in-with-captcha
      </button>
      <button
        onClick={() =>
          void auth
            .signUp({
              email: 'new@example.com',
              password: 'NewPassw0rd!',
              displayName: 'New Member',
              captchaToken: 'captcha-token',
            })
            .then(({ error }) => setResult(error ?? 'ok'))
        }
      >
        sign-up-with-captcha
      </button>
      <button
        onClick={() =>
          void auth
            .requestPasswordReset('member@example.com', 'captcha-token')
            .then((outcome) =>
              setResult(outcome.status === 'failed' ? outcome.error : outcome.status),
            )
        }
      >
        request-reset-with-captcha
      </button>
      <button
        onClick={() => void auth.deleteAccount().then(({ error }) => setResult(error ?? 'ok'))}
      >
        delete-account
      </button>
      <div data-testid="result">{result}</div>
    </div>
  );
}

describe('AuthProvider', () => {
  beforeEach(() => {
    mocks.state.authCallback = null;
    mocks.state.getSessionResult = Promise.resolve({ data: { session: null } });
    mocks.state.signInResult = Promise.resolve({ data: { session: null }, error: null });
    mocks.state.signOutResult = Promise.resolve({ error: null });
    mocks.state.profileResponses = new Map();

    mocks.onAuthStateChange.mockClear();
    mocks.getSession.mockClear();
    mocks.signInWithPassword.mockClear();
    mocks.signOut.mockClear();
    mocks.from.mockClear();
    mocks.profileMaybeSingle.mockClear();
    mocks.subscription.unsubscribe.mockClear();
    mocks.clearPendingGoogleAuthIntent.mockClear();
    mocks.syncPendingGoogleAuthSession.mockClear();
    mocks.updateUser.mockReset();
    mocks.updateUser.mockResolvedValue({ error: null });
    mocks.resetPasswordForEmail.mockReset();
    mocks.resetPasswordForEmail.mockResolvedValue({ error: null });
    mocks.verifyOtp.mockReset();
    mocks.verifyOtp.mockResolvedValue({ error: null });
  });

  it('bootstraps the session and profile from getSession', async () => {
    mocks.state.getSessionResult = Promise.resolve({ data: { session: session('user-1') } });
    mocks.state.profileResponses.set('user-1', {
      data: {
        id: 'user-1',
        display_name: 'Ahsoka Tano',
        role: 'admin',
      },
      error: null,
    });

    render(
      <AuthProvider>
        <Probe />
      </AuthProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId('session').textContent).toBe('user-1');
      expect(screen.getByTestId('profile').textContent).toBe('Ahsoka Tano');
      expect(screen.getByTestId('loading').textContent).toBe('false');
      expect(screen.getByTestId('resolved').textContent).toBe('true');
    });
  });

  it('ignores stale profile responses after the session changes', async () => {
    const firstProfile = deferred<{ data: unknown; error: unknown }>();

    mocks.state.profileResponses.set('user-1', firstProfile.promise);
    mocks.state.profileResponses.set(
      'user-2',
      Promise.resolve({
        data: {
          id: 'user-2',
          display_name: 'Bo-Katan Kryze',
          role: 'user',
        },
        error: null,
      }),
    );

    render(
      <AuthProvider>
        <Probe />
      </AuthProvider>,
    );

    await waitFor(() => {
      expect(mocks.state.authCallback).not.toBeNull();
    });

    mocks.state.authCallback?.('SIGNED_IN', session('user-1'));
    mocks.state.authCallback?.('SIGNED_IN', session('user-2'));

    await waitFor(() => {
      expect(screen.getByTestId('session').textContent).toBe('user-2');
      expect(screen.getByTestId('profile').textContent).toBe('Bo-Katan Kryze');
    });

    firstProfile.resolve({
      data: {
        id: 'user-1',
        display_name: 'Stale Profile',
        role: 'user',
      },
      error: null,
    });

    await waitFor(() => {
      expect(screen.getByTestId('profile').textContent).toBe('Bo-Katan Kryze');
    });
  });

  it('updates state on sign-in and clears it immediately on sign-out', async () => {
    const signOutDeferred = deferred<{ error: null }>();

    mocks.state.signInResult = Promise.resolve({
      data: { session: session('user-1') },
      error: null,
    });
    mocks.state.signOutResult = signOutDeferred.promise;
    mocks.state.profileResponses.set('user-1', {
      data: {
        id: 'user-1',
        display_name: 'Din Djarin',
        role: 'user',
      },
      error: null,
    });

    render(
      <AuthProvider>
        <Probe />
      </AuthProvider>,
    );

    fireEvent.click(screen.getByText('sign-in'));

    await waitFor(() => {
      expect(screen.getByTestId('session').textContent).toBe('user-1');
      expect(screen.getByTestId('profile').textContent).toBe('Din Djarin');
    });

    fireEvent.click(screen.getByText('sign-out'));

    expect(screen.getByTestId('session').textContent).toBe('none');
    expect(screen.getByTestId('profile').textContent).toBe('none');
    expect(mocks.clearPendingGoogleAuthIntent).toHaveBeenCalledTimes(1);

    signOutDeferred.resolve({ error: null });
    await waitFor(() => {
      expect(mocks.signOut).toHaveBeenCalledTimes(1);
    });
  });

  it('syncs pending google auth for signed-in sessions only', async () => {
    render(
      <AuthProvider>
        <Probe />
      </AuthProvider>,
    );

    await waitFor(() => {
      expect(mocks.state.authCallback).not.toBeNull();
    });

    mocks.state.profileResponses.set('user-3', {
      data: {
        id: 'user-3',
        display_name: 'Leia Organa',
        role: 'bossman',
      },
      error: null,
    });

    mocks.state.authCallback?.('SIGNED_IN', session('user-3'));
    mocks.state.authCallback?.('SIGNED_OUT', null);

    await waitFor(() => {
      expect(mocks.syncPendingGoogleAuthSession).toHaveBeenCalledTimes(1);
    });
    expect(mocks.syncPendingGoogleAuthSession).toHaveBeenCalledWith(
      expect.objectContaining({
        session: expect.objectContaining({
          user: expect.objectContaining({ id: 'user-3' }),
        }),
        supabaseConfigured: true,
      }),
    );
  });

  describe('updatePassword', () => {
    async function updatePassword() {
      render(
        <AuthProvider>
          <Probe />
        </AuthProvider>,
      );
      fireEvent.click(screen.getByText('update-password'));
      await waitFor(() => expect(screen.getByTestId('result').textContent).not.toBe(''));
      return screen.getByTestId('result').textContent;
    }

    it('sends the current password with the new one', async () => {
      expect(await updatePassword()).toBe('ok');
      expect(mocks.updateUser).toHaveBeenCalledWith({
        password: 'NewPassw0rd!',
        current_password: 'OldPassw0rd!',
      });
    });

    it.each([
      ['current_password_required', 'Enter your current password.'],
      ['current_password_invalid', 'Your current password is incorrect.'],
      [
        'reauthentication_needed',
        'For your security, sign out and sign back in, then change your password.',
      ],
      ['same_password', 'Your new password must be different from your current password.'],
    ])('explains the %s error', async (code, message) => {
      mocks.updateUser.mockResolvedValue({ error: { code, message: 'backend message' } });
      expect(await updatePassword()).toBe(message);
    });

    it('passes other errors through unchanged', async () => {
      mocks.updateUser.mockResolvedValue({
        error: { code: 'weak_password', message: 'Password is too weak.' },
      });
      expect(await updatePassword()).toBe('Password is too weak.');
    });
  });

  describe('deleteAccount', () => {
    async function deleteSignedIn() {
      mocks.deleteAccountRequest.mockClear();
      mocks.state.getSessionResult = Promise.resolve({ data: { session: session('user-1') } });
      render(
        <AuthProvider>
          <Probe />
        </AuthProvider>,
      );
      await waitFor(() => expect(screen.getByTestId('session').textContent).toBe('user-1'));
      fireEvent.click(screen.getByRole('button', { name: 'delete-account' }));
      await waitFor(() => expect(screen.getByTestId('result').textContent).not.toBe(''));
      expect(mocks.deleteAccountRequest).toHaveBeenCalledTimes(1);
      return screen.getByTestId('result').textContent;
    }

    it('asks for the deletion once, then signs out', async () => {
      expect(await deleteSignedIn()).toBe('ok');
      expect(screen.getByTestId('session').textContent).toBe('none');
      expect(mocks.signOut).toHaveBeenCalledWith({ scope: 'local' });
    });

    it('stays signed in when the deletion is refused', async () => {
      mocks.deleteAccountRequest.mockResolvedValueOnce({ error: 'Delete failed' });
      expect(await deleteSignedIn()).toBe('Delete failed');
      expect(screen.getByTestId('session').textContent).toBe('user-1');
    });
  });

  describe('CAPTCHA tokens', () => {
    const CAPTCHA_FAILED = {
      code: 'captcha_failed',
      message: 'captcha protection: request disallowed (invalid-input-response)',
    };

    async function run(button: string) {
      render(
        <AuthProvider>
          <Probe />
        </AuthProvider>,
      );
      fireEvent.click(screen.getByText(button));
      await waitFor(() => expect(screen.getByTestId('result').textContent).not.toBe(''));
      return screen.getByTestId('result').textContent;
    }

    it('sends the token with a password sign-in', async () => {
      expect(await run('sign-in-with-captcha')).toBe('ok');
      expect(mocks.signInWithPassword).toHaveBeenCalledWith({
        email: 'user@example.com',
        password: 'password',
        options: { captchaToken: 'captcha-token' },
      });
    });

    it('sends the token with a sign-up', async () => {
      expect(await run('sign-up-with-captcha')).toBe('ok');
      expect(mocks.signUp).toHaveBeenCalledWith(
        expect.objectContaining({
          options: expect.objectContaining({ captchaToken: 'captcha-token' }),
        }),
      );
    });

    it('sends the token with a recovery request', async () => {
      expect(await run('request-reset-with-captcha')).toBe('sent');
      expect(mocks.resetPasswordForEmail).toHaveBeenCalledWith('member@example.com', {
        captchaToken: 'captcha-token',
      });
    });

    it('explains a failed security check on sign-in', async () => {
      mocks.state.signInResult = Promise.resolve({
        data: { session: null },
        error: CAPTCHA_FAILED,
      } as never);
      expect(await run('sign-in-with-captcha')).toBe(
        'The security check failed. Please try again.',
      );
    });

    it('explains a failed security check on sign-up', async () => {
      mocks.signUp.mockResolvedValueOnce({ error: CAPTCHA_FAILED } as never);
      expect(await run('sign-up-with-captcha')).toBe(
        'The security check failed. Please try again.',
      );
    });

    it('explains a failed security check on a recovery request', async () => {
      mocks.resetPasswordForEmail.mockResolvedValue({ error: CAPTCHA_FAILED });
      expect(await run('request-reset-with-captcha')).toBe(
        'The security check failed. Please try again.',
      );
    });
  });

  describe('password recovery', () => {
    async function run(button: string) {
      render(
        <AuthProvider>
          <Probe />
        </AuthProvider>,
      );
      fireEvent.click(screen.getByText(button));
      await waitFor(() => expect(screen.getByTestId('result').textContent).not.toBe(''));
      return screen.getByTestId('result').textContent;
    }

    it('requests a recovery email and reports it as sent', async () => {
      expect(await run('request-reset')).toBe('sent');
      expect(mocks.resetPasswordForEmail).toHaveBeenCalledWith('member@example.com', {
        captchaToken: undefined,
      });
    });

    // The backend refuses a quick repeat only for addresses that have an account.
    it('reports a quick repeat for the same address as sent, so it reveals nothing', async () => {
      mocks.resetPasswordForEmail.mockResolvedValue({
        error: {
          code: 'over_email_send_rate_limit',
          message: 'For security purposes, you can only request this after 59 seconds.',
        },
      });
      expect(await run('request-reset')).toBe('sent');
    });

    it('reports the project-wide email limit as rate limited', async () => {
      mocks.resetPasswordForEmail.mockResolvedValue({
        error: { code: 'over_email_send_rate_limit', message: 'Email rate limit exceeded' },
      });
      expect(await run('request-reset')).toBe('rate_limited');
    });

    it('verifies a recovery link by its token hash', async () => {
      expect(await run('verify-recovery')).toBe('verified');
      expect(mocks.verifyOtp).toHaveBeenCalledWith({ token_hash: 'token-hash', type: 'recovery' });
    });

    it('explains an expired or used recovery link', async () => {
      mocks.verifyOtp.mockResolvedValue({ error: { code: 'otp_expired', message: 'expired' } });
      expect(await run('verify-recovery')).toBe('expired');
    });

    it('tells a failed check apart from an expired link', async () => {
      mocks.verifyOtp.mockResolvedValue({ error: { code: '', message: 'Failed to fetch' } });
      expect(await run('verify-recovery')).toBe(
        "We couldn't check your reset link. Check your connection and try again.",
      );
    });

    it('sets the new password, then signs out every other session', async () => {
      expect(await run('complete-reset')).toBe('ok, others signed out: true');
      expect(mocks.updateUser).toHaveBeenCalledWith({ password: 'NewPassw0rd!' });
      expect(mocks.signOut).toHaveBeenCalledWith({ scope: 'others' });
    });

    it('says so when other sessions could not be signed out', async () => {
      mocks.state.signOutResult = Promise.resolve({ error: { message: 'network' } } as never);
      expect(await run('complete-reset')).toBe('ok, others signed out: false');
    });

    it('keeps other sessions when the new password is refused', async () => {
      mocks.updateUser.mockResolvedValue({
        error: { code: 'same_password', message: 'same' },
      });
      expect(await run('complete-reset')).toBe(
        'Your new password must be different from your current password.',
      );
      expect(mocks.signOut).not.toHaveBeenCalled();
    });
  });
});
