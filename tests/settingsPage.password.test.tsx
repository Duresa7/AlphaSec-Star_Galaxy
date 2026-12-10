import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { MemoryRouter } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  auth: {
    session: null as unknown,
    profile: { display_name: 'Test Member' },
    refreshProfile: vi.fn(async () => {}),
    updateEmail: vi.fn(async (): Promise<{ error: string | null }> => ({ error: null })),
    updatePassword: vi.fn(async (): Promise<{ error: string | null }> => ({ error: null })),
    deleteAccount: vi.fn(async () => ({ error: null })),
  },
  logAction: vi.fn(async () => {}),
  logOwnAction: vi.fn(async () => {}),
}));

vi.mock('@/hooks/useAuth', () => ({ useAuth: () => mocks.auth }));
vi.mock('@/data/supabaseStorage', () => ({
  updateDisplayName: vi.fn(async () => ({ error: null })),
  logAction: mocks.logAction,
  logOwnAction: mocks.logOwnAction,
}));
vi.mock('@/components/news/NewsShell', () => ({
  NewsShell: ({ children }: { children: ReactNode }) => children,
}));
vi.mock('@/components/news/theme/newsTheme', () => ({
  useNewsThemeContext: () => ({ theme: 'dark', setTheme: vi.fn() }),
}));

import { SettingsPage } from '@/pages/SettingsPage';

function sessionWithProviders(providers: string[]) {
  return {
    user: {
      id: 'user-1',
      email: 'member@example.com',
      app_metadata: { provider: providers[0], providers },
      identities: providers.map((provider) => ({ provider })),
    },
  };
}

function renderSettings() {
  render(
    <MemoryRouter>
      <SettingsPage />
    </MemoryRouter>,
  );
}

function changePassword({ current = 'OldPassw0rd!', next = 'NewPassw0rd!' } = {}) {
  fireEvent.change(screen.getByPlaceholderText('Your current password'), {
    target: { value: current },
  });
  fireEvent.change(screen.getByPlaceholderText('Min 8 chars, mixed case, digit, special'), {
    target: { value: next },
  });
  fireEvent.change(screen.getByPlaceholderText('Re-enter new password'), {
    target: { value: next },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Update Password' }));
}

describe('Settings password change', () => {
  beforeEach(() => {
    mocks.auth.session = sessionWithProviders(['email']);
    mocks.auth.updatePassword.mockReset();
    mocks.auth.updatePassword.mockResolvedValue({ error: null });
    mocks.auth.updateEmail.mockReset();
    mocks.auth.updateEmail.mockResolvedValue({ error: null });
    mocks.logAction.mockClear();
    mocks.logOwnAction.mockClear();
  });

  it('sends the current password and records the change in the audit log', async () => {
    renderSettings();
    changePassword();

    expect(await screen.findByText('Password updated successfully.')).toBeTruthy();
    expect(mocks.auth.updatePassword).toHaveBeenCalledWith('NewPassw0rd!', 'OldPassw0rd!');
    expect(mocks.logOwnAction).toHaveBeenCalledWith('password_changed');
    expect((screen.getByPlaceholderText('Your current password') as HTMLInputElement).value).toBe(
      '',
    );
  });

  it('shows the error and records nothing when the update is refused', async () => {
    mocks.auth.updatePassword.mockResolvedValue({ error: 'Your current password is incorrect.' });
    renderSettings();
    changePassword();

    expect(await screen.findByText('Your current password is incorrect.')).toBeTruthy();
    expect(mocks.logOwnAction).not.toHaveBeenCalled();
  });

  it('sends nothing until the current password is filled in', () => {
    renderSettings();
    changePassword({ current: '' });

    expect(mocks.auth.updatePassword).not.toHaveBeenCalled();
  });

  it('records an email change through the self-service audit function', async () => {
    renderSettings();
    fireEvent.change(screen.getByPlaceholderText('new@example.com'), {
      target: { value: 'new-address@example.com' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Update Email' }));

    await waitFor(() =>
      expect(mocks.logOwnAction).toHaveBeenCalledWith('email_changed', {
        newEmail: 'new-address@example.com',
      }),
    );
    expect(mocks.logAction).not.toHaveBeenCalled();
  });

  it('records a display name change through the self-service audit function', async () => {
    renderSettings();
    fireEvent.change(screen.getByPlaceholderText('Your display name'), {
      target: { value: 'Renamed Member' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save Name' }));

    await waitFor(() =>
      expect(mocks.logOwnAction).toHaveBeenCalledWith('display_name_changed', {
        previous: 'Test Member',
      }),
    );
    expect(mocks.logAction).not.toHaveBeenCalled();
  });

  it('keeps hiding the password section for Google-only accounts', () => {
    mocks.auth.session = sessionWithProviders(['google']);
    renderSettings();

    expect(screen.queryByText('Change Password')).toBeNull();
    expect(screen.queryByPlaceholderText('Your current password')).toBeNull();
  });
});
