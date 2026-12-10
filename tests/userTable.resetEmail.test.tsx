import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { UserTable } from '@/components/admin/UserTable';
import type { UserManagementProfile } from '@/types';

function profile(overrides: Partial<UserManagementProfile>): UserManagementProfile {
  return {
    id: 'member-1',
    display_name: 'Member One',
    email: null,
    role: 'user',
    galaxy_map_requested: false,
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
    can_manage: true,
    ...overrides,
  };
}

const ME = profile({ id: 'me', display_name: 'Me', role: 'admin', can_manage: false });
const MEMBER = profile({ id: 'member-1', display_name: 'Member One' });
const OTHER_ADMIN = profile({
  id: 'admin-2',
  display_name: 'Other Admin',
  role: 'admin',
  can_manage: false,
});

function renderTable(
  onSendResetEmail: (userId: string) => Promise<{ error: string | null }> = vi.fn(async () => ({
    error: null,
  })),
) {
  render(
    <UserTable
      users={[ME, MEMBER, OTHER_ADMIN]}
      pendingRequests={[]}
      loading={false}
      isBossman={false}
      currentUserId={ME.id}
      assignableRoles={['user', 'galaxy_user']}
      roleUpdating={null}
      isFiltered={false}
      onRoleChange={vi.fn()}
      onSendResetEmail={onSendResetEmail}
    />,
  );
  return onSendResetEmail;
}

function rowFor(name: string) {
  return screen.getByText(name).closest('tr')!;
}

function askToSendResetTo(name: string) {
  fireEvent.click(within(rowFor(name)).getByRole('button', { name: 'Send reset email' }));
}

describe('UserTable send reset email', () => {
  it('offers the action only on rows the caller can manage', () => {
    renderTable();

    expect(
      within(rowFor('Member One')).getByRole('button', { name: 'Send reset email' }),
    ).toBeTruthy();
    expect(within(rowFor('Me')).queryByRole('button', { name: 'Send reset email' })).toBeNull();
    expect(
      within(rowFor('Other Admin')).queryByRole('button', { name: 'Send reset email' }),
    ).toBeNull();
  });

  it('asks for confirmation and sends nothing when cancelled', () => {
    const send = renderTable();

    askToSendResetTo('Member One');
    expect(screen.getByText(/Send Member One a link to choose a new password\?/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));

    expect(send).not.toHaveBeenCalled();
    expect(screen.queryByText(/Send Member One a link/)).toBeNull();
  });

  it('sends the email for that member once confirmed and says so', async () => {
    const send = renderTable();

    askToSendResetTo('Member One');
    fireEvent.click(screen.getByRole('button', { name: 'Send email' }));

    expect(send).toHaveBeenCalledWith('member-1');
    expect(await within(rowFor('Member One')).findByRole('status')).toHaveProperty(
      'textContent',
      'Reset email sent.',
    );
  });

  it('shows why a send failed', async () => {
    renderTable(async () => ({
      error: 'This member signs in with Google only, so there is no password to reset.',
    }));

    askToSendResetTo('Member One');
    fireEvent.click(screen.getByRole('button', { name: 'Send email' }));

    expect(await within(rowFor('Member One')).findByRole('alert')).toHaveProperty(
      'textContent',
      'This member signs in with Google only, so there is no password to reset.',
    );
  });

  it('cannot send twice while a send is in flight', async () => {
    type Outcome = { error: string | null };
    let finish: (result: Outcome) => void = () => {};
    const send = renderTable(vi.fn(() => new Promise<Outcome>((resolve) => (finish = resolve))));

    askToSendResetTo('Member One');
    fireEvent.click(screen.getByRole('button', { name: 'Send email' }));

    const sending = within(rowFor('Member One')).getByRole('button', { name: 'Sending…' });
    expect(sending).toHaveProperty('disabled', true);
    fireEvent.click(sending);
    expect(send).toHaveBeenCalledTimes(1);

    finish({ error: null });
    expect(await within(rowFor('Member One')).findByRole('status')).toBeTruthy();
  });
});
