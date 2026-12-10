import { act, fireEvent, render, screen, waitFor, type RenderResult } from '@testing-library/react';
import type { ComponentType } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { PasswordResetRequestOutcome } from '@/contexts/authContextHelpers';
import type { TurnstileRenderOptions } from '@/lib/turnstile';

const mocks = vi.hoisted(() => ({
  signIn: vi.fn(async (): Promise<{ error: string | null }> => ({ error: null })),
  signUp: vi.fn(async (): Promise<{ error: string | null }> => ({ error: null })),
  requestPasswordReset: vi.fn(async (): Promise<PasswordResetRequestOutcome> => ({
    status: 'sent',
  })),
  widgets: [] as TurnstileRenderOptions[],
}));

vi.mock('@/hooks/useAuth', () => ({
  useAuth: () => ({
    signIn: mocks.signIn,
    signUp: mocks.signUp,
    signInWithGoogle: vi.fn(),
    requestPasswordReset: mocks.requestPasswordReset,
  }),
}));

vi.mock('@/lib/turnstile', () => ({
  TURNSTILE_SITE_KEY: 'test-site-key',
  loadTurnstile: async () => ({
    render: (_container: HTMLElement, options: TurnstileRenderOptions) => {
      mocks.widgets.push(options);
      return `widget-${mocks.widgets.length}`;
    },
    remove: () => {},
  }),
}));

import { AuthModal } from '@/components/auth/AuthModal';
import { NewsAuthModal } from '@/components/news/NewsAuthModal';

const modals: [string, ComponentType<{ open: boolean; onClose: () => void }>][] = [
  ['galaxy sign-in modal', AuthModal],
  ['news sign-in modal', NewsAuthModal],
];

async function securityCheck(round: number): Promise<TurnstileRenderOptions> {
  await waitFor(() => expect(mocks.widgets).toHaveLength(round));
  return mocks.widgets[round - 1];
}

async function passSecurityCheck(round: number, token: string) {
  const widget = await securityCheck(round);
  act(() => widget.callback(token));
}

function fill(placeholder: string, value: string) {
  fireEvent.change(screen.getByPlaceholderText(placeholder), { target: { value } });
}

function submitButton(name: string) {
  return screen.getByRole('button', { name }) as HTMLButtonElement;
}

const WAITING_FOR_CHECK = 'Running security check…';

describe.each(modals)('Security check in the %s', (_name, Modal) => {
  let view: RenderResult;

  beforeEach(() => {
    mocks.widgets = [];
    mocks.signIn.mockReset();
    mocks.signIn.mockResolvedValue({ error: null });
    mocks.signUp.mockReset();
    mocks.signUp.mockResolvedValue({ error: null });
    mocks.requestPasswordReset.mockReset();
    mocks.requestPasswordReset.mockResolvedValue({ status: 'sent' });
    view = render(<Modal open onClose={() => {}} />);
  });

  it('keeps the form from submitting until the check passes', async () => {
    expect(submitButton(WAITING_FOR_CHECK).disabled).toBe(true);

    await passSecurityCheck(1, 'token-1');

    expect(submitButton('Sign In').disabled).toBe(false);
  });

  it('sends the token with a sign-in', async () => {
    await passSecurityCheck(1, 'token-1');
    fill('you@example.com', 'member@example.com');
    fill('Your password', 'Passw0rd!');
    fireEvent.click(submitButton('Sign In'));

    await waitFor(() =>
      expect(mocks.signIn).toHaveBeenCalledWith('member@example.com', 'Passw0rd!', 'token-1'),
    );
  });

  it('sends the token with a sign-up', async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Sign Up' }));
    await passSecurityCheck(1, 'token-1');
    fill('Your name', 'New Member');
    fill('you@example.com', 'new@example.com');
    fill('Min 8 chars, mixed case, digit, special', 'NewPassw0rd!');
    fill('Re-enter password', 'NewPassw0rd!');
    fireEvent.click(submitButton('Create Account'));

    await waitFor(() =>
      expect(mocks.signUp).toHaveBeenCalledWith({
        email: 'new@example.com',
        password: 'NewPassw0rd!',
        displayName: 'New Member',
        galaxyMapRequested: false,
        captchaToken: 'token-1',
      }),
    );
  });

  it('sends the token with a forgot password request', async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Forgot password?' }));
    await passSecurityCheck(1, 'token-1');
    fill('you@example.com', 'member@example.com');
    fireEvent.click(submitButton('Send reset link'));

    await waitFor(() =>
      expect(mocks.requestPasswordReset).toHaveBeenCalledWith('member@example.com', 'token-1'),
    );
  });

  it('runs a fresh check after each attempt, because a token works only once', async () => {
    mocks.signIn.mockResolvedValue({ error: 'Invalid login credentials' });
    await passSecurityCheck(1, 'token-1');
    fill('you@example.com', 'member@example.com');
    fill('Your password', 'Wr0ng-password!');
    fireEvent.click(submitButton('Sign In'));
    expect(await screen.findByText('Invalid login credentials')).toBeTruthy();

    expect(submitButton(WAITING_FOR_CHECK).disabled).toBe(true);
    await passSecurityCheck(2, 'token-2');
    fireEvent.click(submitButton('Sign In'));

    await waitFor(() =>
      expect(mocks.signIn).toHaveBeenLastCalledWith(
        'member@example.com',
        'Wr0ng-password!',
        'token-2',
      ),
    );
  });

  it('still lets the member try when the check cannot run, leaving the decision to the server', async () => {
    const widget = await securityCheck(1);
    act(() => widget['error-callback']());
    fill('you@example.com', 'member@example.com');
    fill('Your password', 'Passw0rd!');
    fireEvent.click(submitButton('Sign In'));

    await waitFor(() =>
      expect(mocks.signIn).toHaveBeenCalledWith('member@example.com', 'Passw0rd!', undefined),
    );
  });

  it('explains a check that could not finish and lets the member retry it', async () => {
    const widget = await securityCheck(1);
    act(() => widget['error-callback']());

    expect(screen.getByRole('alert').textContent).toContain(
      "The security check couldn't finish. Check your connection, then try again.",
    );
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));

    await passSecurityCheck(2, 'token-2');
    expect(screen.queryByRole('alert')).toBeNull();
    expect(submitButton('Sign In').disabled).toBe(false);
  });

  it('says it is waiting for a new token when the old one expires', async () => {
    await passSecurityCheck(1, 'token-1');
    act(() => mocks.widgets[0]['expired-callback']());

    expect(submitButton(WAITING_FOR_CHECK).disabled).toBe(true);
  });

  it('drops the token when the modal closes, so a reopened form runs a new check', async () => {
    await passSecurityCheck(1, 'token-1');
    view.rerender(<Modal open={false} onClose={() => {}} />);
    view.rerender(<Modal open onClose={() => {}} />);

    expect(submitButton(WAITING_FOR_CHECK).disabled).toBe(true);
    await passSecurityCheck(2, 'token-2');
    expect(submitButton('Sign In').disabled).toBe(false);
  });
});
