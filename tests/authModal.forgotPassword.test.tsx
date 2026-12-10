import { act, fireEvent, render, screen } from '@testing-library/react';
import type { ComponentType } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PasswordResetRequestOutcome } from '@/contexts/authContextHelpers';

const mocks = vi.hoisted(() => ({
  requestPasswordReset: vi.fn(async (): Promise<PasswordResetRequestOutcome> => ({
    status: 'sent',
  })),
}));

vi.mock('@/hooks/useAuth', () => ({
  useAuth: () => ({
    signIn: vi.fn(),
    signUp: vi.fn(),
    signInWithGoogle: vi.fn(),
    requestPasswordReset: mocks.requestPasswordReset,
  }),
}));

import { AuthModal } from '@/components/auth/AuthModal';
import { NewsAuthModal } from '@/components/news/NewsAuthModal';

const SENT_MESSAGE =
  "If an account exists for that email, we've sent a link to reset your password. If you signed up with Google, use Continue with Google instead.";

const modals: [string, ComponentType<{ open: boolean; onClose: () => void }>][] = [
  ['galaxy sign-in modal', AuthModal],
  ['news sign-in modal', NewsAuthModal],
];

describe.each(modals)('Forgot password in the %s', (_name, Modal) => {
  beforeEach(() => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    mocks.requestPasswordReset.mockReset();
    mocks.requestPasswordReset.mockResolvedValue({ status: 'sent' });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  function requestReset(email: string) {
    fireEvent.change(screen.getByPlaceholderText('you@example.com'), {
      target: { value: email },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Send reset link' }));
  }

  // Lets the cooldown's interval start before the clock jumps past it.
  async function waitOutCooldown() {
    await act(async () => {});
    act(() => vi.advanceTimersByTime(60_000));
  }

  function openForgotForm() {
    render(<Modal open onClose={() => {}} />);
    fireEvent.click(screen.getByRole('button', { name: 'Forgot password?' }));
  }

  it('shows the same confirmation whether or not the account exists', async () => {
    openForgotForm();
    requestReset('member@example.com');
    expect(await screen.findByText(SENT_MESSAGE)).toBeTruthy();

    await waitOutCooldown();
    requestReset('nobody@example.com');
    expect(await screen.findByText(SENT_MESSAGE)).toBeTruthy();

    expect(mocks.requestPasswordReset.mock.calls).toEqual([
      ['member@example.com', undefined],
      ['nobody@example.com', undefined],
    ]);
  });

  it('holds the send button for a minute after sending', async () => {
    openForgotForm();
    requestReset('member@example.com');
    await screen.findByText(SENT_MESSAGE);

    const button = screen.getByRole('button', { name: /Send again in \d+s/ }) as HTMLButtonElement;
    expect(button.disabled).toBe(true);

    await waitOutCooldown();
    expect(
      (screen.getByRole('button', { name: 'Send reset link' }) as HTMLButtonElement).disabled,
    ).toBe(false);
  });

  it('explains a rate-limited request', async () => {
    mocks.requestPasswordReset.mockResolvedValue({ status: 'rate_limited' });
    openForgotForm();
    requestReset('member@example.com');

    expect(
      await screen.findByText(
        'Too many reset emails have been requested. Please wait a few minutes and try again.',
      ),
    ).toBeTruthy();
  });

  it('returns to sign in', () => {
    openForgotForm();
    fireEvent.click(screen.getByRole('button', { name: 'Back to sign in' }));

    expect(screen.getByPlaceholderText('Your password')).toBeTruthy();
  });
});
