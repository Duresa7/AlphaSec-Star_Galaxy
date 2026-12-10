import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { PasswordResetCompletion, RecoveryTokenOutcome } from '@/contexts/authContextHelpers';

const mocks = vi.hoisted(() => ({
  verifyRecoveryToken: vi.fn(async (): Promise<RecoveryTokenOutcome> => ({ status: 'verified' })),
  completePasswordReset: vi.fn(async (): Promise<PasswordResetCompletion> => ({
    error: null,
    otherSessionsSignedOut: true,
  })),
  logOwnAction: vi.fn(async () => {}),
}));

vi.mock('@/hooks/useAuth', () => ({
  useAuth: () => ({
    verifyRecoveryToken: mocks.verifyRecoveryToken,
    completePasswordReset: mocks.completePasswordReset,
  }),
}));
vi.mock('@/data/supabaseStorage', () => ({ logOwnAction: mocks.logOwnAction }));

import { ResetPasswordPage } from '@/pages/ResetPasswordPage';

const RECOVERY_LINK = '/reset-password?token_hash=hash-123&type=recovery';

function HomeProbe() {
  const location = useLocation();
  return <div data-testid="home">{JSON.stringify(location.state)}</div>;
}

function renderPage(path = RECOVERY_LINK) {
  render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/reset-password" element={<ResetPasswordPage />} />
        <Route path="/" element={<HomeProbe />} />
      </Routes>
    </MemoryRouter>,
  );
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

async function continueToForm() {
  fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
  await screen.findByPlaceholderText('New password');
}

function submitNewPassword(password: string, confirm = password) {
  fireEvent.change(screen.getByPlaceholderText('New password'), { target: { value: password } });
  fireEvent.change(screen.getByPlaceholderText('Re-enter new password'), {
    target: { value: confirm },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Set new password' }));
}

describe('ResetPasswordPage', () => {
  beforeEach(() => {
    mocks.verifyRecoveryToken.mockReset();
    mocks.verifyRecoveryToken.mockResolvedValue({ status: 'verified' });
    mocks.completePasswordReset.mockReset();
    mocks.completePasswordReset.mockResolvedValue({ error: null, otherSessionsSignedOut: true });
    mocks.logOwnAction.mockClear();
  });

  it('waits for Continue before using the link', () => {
    renderPage();

    expect(screen.getByRole('button', { name: 'Continue' })).toBeTruthy();
    expect(mocks.verifyRecoveryToken).not.toHaveBeenCalled();
    expect(screen.queryByPlaceholderText('New password')).toBeNull();
  });

  it('shows that the link is being checked', async () => {
    const verification = deferred<RecoveryTokenOutcome>();
    mocks.verifyRecoveryToken.mockReturnValue(verification.promise);
    renderPage();

    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));

    expect(await screen.findByText('Checking your reset link...')).toBeTruthy();
    expect(mocks.verifyRecoveryToken).toHaveBeenCalledWith('hash-123');
    verification.resolve({ status: 'verified' });
    expect(await screen.findByPlaceholderText('New password')).toBeTruthy();
  });

  it('explains an expired or used link and offers a new one', async () => {
    mocks.verifyRecoveryToken.mockResolvedValue({ status: 'expired' });
    renderPage();
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));

    expect(
      await screen.findByText('This reset link has expired or has already been used.'),
    ).toBeTruthy();
    expect(screen.queryByPlaceholderText('New password')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Request a new link' }));
    expect(JSON.parse(screen.getByTestId('home').textContent ?? '')).toEqual({
      showAuthModal: true,
      authMode: 'forgot',
    });
  });

  it('lets the member retry when the link could not be checked', async () => {
    mocks.verifyRecoveryToken.mockResolvedValueOnce({ status: 'failed', error: 'Network down.' });
    renderPage();
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));

    expect(await screen.findByText('Network down.')).toBeTruthy();
    await continueToForm();
    expect(mocks.verifyRecoveryToken).toHaveBeenCalledTimes(2);
  });

  it('refuses to show the form without a recovery link', () => {
    renderPage('/reset-password');

    expect(screen.getByText('This reset link is missing or incomplete.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Continue' })).toBeNull();
    expect(screen.queryByPlaceholderText('New password')).toBeNull();
  });

  it('applies the signup password rules', async () => {
    renderPage();
    await continueToForm();

    submitNewPassword('weak');
    expect(await screen.findByText(/^Password requires:/)).toBeTruthy();

    submitNewPassword('NewPassw0rd!', 'Different1!');
    expect(await screen.findByText('Passwords do not match')).toBeTruthy();
    expect(mocks.completePasswordReset).not.toHaveBeenCalled();
  });

  it('resets the password, records it and leads into the app', async () => {
    renderPage();
    await continueToForm();

    submitNewPassword('NewPassw0rd!');

    expect(await screen.findByText('Your password has been reset.')).toBeTruthy();
    expect(mocks.completePasswordReset).toHaveBeenCalledWith('NewPassw0rd!');
    expect(mocks.logOwnAction).toHaveBeenCalledWith('password_reset_completed');
    expect(screen.getByText(/every other device has been signed out/)).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Continue to AlphaSec' }).getAttribute('href')).toBe(
      '/',
    );
  });

  it('warns when other devices could not be signed out', async () => {
    mocks.completePasswordReset.mockResolvedValue({ error: null, otherSessionsSignedOut: false });
    renderPage();
    await continueToForm();

    submitNewPassword('NewPassw0rd!');

    expect(await screen.findByText(/couldn't sign out your other devices/)).toBeTruthy();
  });

  it('keeps the form open when the new password is refused', async () => {
    mocks.completePasswordReset.mockResolvedValue({
      error: 'Your new password must be different from your current password.',
    });
    renderPage();
    await continueToForm();

    submitNewPassword('NewPassw0rd!');

    expect(
      await screen.findByText('Your new password must be different from your current password.'),
    ).toBeTruthy();
    expect(screen.getByPlaceholderText('New password')).toBeTruthy();
    expect(mocks.logOwnAction).not.toHaveBeenCalled();
  });
});
