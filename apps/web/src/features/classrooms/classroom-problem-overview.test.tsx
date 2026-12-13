import type { ReactNode } from 'react';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { apiRequest } from '../../services/api';
import { ClassroomProblemOverview } from './classroom-problem-overview';

vi.mock('../../services/api', () => ({ apiRequest: vi.fn() }));
vi.mock('../../lib/supabase/config', () => ({ supabaseConfigured: true }));
vi.mock('../../providers/app-providers', () => ({ useColorMode: () => ({ mode: 'dark' }) }));
// Không gian làm bài có realtime/Monaco riêng; ở đây chỉ cần biết bài nào đang được mở.
vi.mock('../problems/problem-workspace', () => ({
  ProblemWorkspacePanel: ({ slug }: { slug: string }) => <div data-testid="workspace">{slug}</div>,
}));

// 12 bài để có 2 trang (10 bài/trang).
const problems = Array.from({ length: 12 }, (_, i) => {
  const n = String(i + 1).padStart(2, '0');
  return { id: `p${i + 1}`, slug: `bai-${i + 1}`, title: `Bài ${n}. Bài số ${i + 1}`, difficulty: 'easy' };
});

vi.mocked(apiRequest).mockImplementation(async (path: string) => {
  if (path === '/classrooms/c1') return { success: true, data: { id: 'c1', name: 'Tin 11', memberStatus: 'owner' } };
  if (path.startsWith('/problems?')) return { success: true, data: { items: problems, total: problems.length } };
  if (path === '/classrooms/c1/results') {
    return {
      success: true,
      data: {
        problems: problems.map(({ id, title }) => ({ id, title })),
        students: [
          {
            userId: 's1',
            email: 'khang@example.com',
            problemStatuses: { p1: { problemId: 'p1', status: 'passed', passedCount: 3, totalCount: 3 } },
          },
        ],
      },
    };
  }
  throw new Error(`unexpected ${path}`);
});

const scrollIntoView = vi.fn();

function renderOverview(focus?: string) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  return render(<ClassroomProblemOverview classroomId="c1" focus={focus} />, { wrapper });
}

describe('ClassroomProblemOverview', () => {
  afterEach(cleanup);

  beforeAll(() => {
    process.env.NEXT_PUBLIC_API_URL = 'http://api.test';
    window.scrollTo = vi.fn();
    Element.prototype.scrollIntoView = scrollIntoView;
    // Pagination của Ant Design đọc breakpoint qua matchMedia, jsdom không có sẵn.
    window.matchMedia = ((query: string) => ({
      matches: false,
      media: query,
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })) as unknown as typeof window.matchMedia;
  });

  it('mỗi trang 10 câu; bấm một bài ở trang khác thì sang trang đó, cuộn tới bài và tự đóng danh sách', async () => {
    renderOverview();
    const list = await screen.findByRole('list', { name: 'Danh sách bài' });
    await waitFor(() => expect(screen.getAllByTestId('workspace')).toHaveLength(10));
    expect(within(list).getByRole('button', { name: /Bài 01/ }).textContent).toContain('Đạt');

    fireEvent.click(within(list).getByRole('button', { name: /Bài 12/ }));

    await waitFor(() => expect(screen.getAllByTestId('workspace').map((el) => el.textContent)).toEqual(['bai-11', 'bai-12']));
    expect(screen.queryByRole('list', { name: 'Danh sách bài' })).toBeNull();
    await waitFor(() => expect(scrollIntoView).toHaveBeenCalled());
    expect((scrollIntoView.mock.contexts.at(-1) as HTMLElement).id).toBe('overview-problem-p12');

    fireEvent.click(screen.getByRole('button', { name: /Danh sách bài \(12\)/ }));
    expect(screen.getByRole('list', { name: 'Danh sách bài' })).toBeTruthy();
  });

  it('mở từ nút "Mở bài" (có focus) thì vào đúng trang của bài, danh sách đóng sẵn', async () => {
    renderOverview('p11');
    await waitFor(() => expect(screen.getAllByTestId('workspace').map((el) => el.textContent)).toEqual(['bai-11', 'bai-12']));
    expect(screen.queryByRole('list', { name: 'Danh sách bài' })).toBeNull();
  });
});
