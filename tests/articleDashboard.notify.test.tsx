import { fireEvent, render, screen, within, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import type { ReactNode } from 'react';
import { it, expect, vi } from 'vitest';
import { ArticleDashboardPage } from '@/pages/ArticleDashboardPage';

const mocks = vi.hoisted(() => ({ from: vi.fn(), rpc: vi.fn() }));
vi.mock('@/lib/supabase', () => ({ supabaseConfigured: true, supabase: mocks }));
vi.mock('@/components/news/NewsShell', () => ({
  NewsShell: ({ children }: { children: ReactNode }) => children,
}));
vi.mock('@/data/articleStorage', () => ({
  fetchArticles: async () =>
    [false, true].map((published) => ({
      id: published ? 'live' : 'draft',
      slug: published ? 'live' : 'private',
      title: published ? 'Live post' : 'Private post',
      published,
      isFeatured: false,
      isTrending: false,
      createdAt: '2026-12-21',
    })),
}));
vi.mock('@/data/feedbackStorage', () => ({ fetchFeedback: async () => [] }));
vi.mock('@/data/timelineStorage', () => ({ fetchTimelineEntries: async () => [] }));

it('offers Notify only for published posts and never inserts from a stale dashboard', async () => {
  vi.spyOn(window, 'confirm').mockReturnValue(true);
  const alert = vi.spyOn(window, 'alert').mockImplementation(() => {});
  mocks.rpc.mockResolvedValue({ error: { code: 'PGRST202', message: 'unavailable' } });
  render(
    <MemoryRouter>
      <ArticleDashboardPage />
    </MemoryRouter>,
  );
  const draft = await screen.findByRole('row', { name: /Private post/ });
  expect(within(draft).queryByText('Notify')).toBeNull();
  fireEvent.click(within(screen.getByRole('row', { name: /Live post/ })).getByText('Notify'));
  await waitFor(() => expect(alert).toHaveBeenCalledWith('Failed to send notification.'));
  expect(mocks.rpc).toHaveBeenCalledWith('announce_article', { p_article_id: 'live' });
  expect(mocks.from).not.toHaveBeenCalled();
});
