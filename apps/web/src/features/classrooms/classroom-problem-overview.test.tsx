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

const problems = [
  { id: 'p1', slug: 'bai-1', title: 'Bài 01. Chu vi hình tròn', difficulty: 'easy' },
  { id: 'p2', slug: 'bai-2', title: 'Bài 02. Phương trình bậc hai', difficulty: 'medium' },
];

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
  });

  it('mở danh sách bài kèm tiến độ; bấm một bài thì mở bài đó và tự đóng danh sách', async () => {
    renderOverview();
    const list = await screen.findByRole('list', { name: 'Danh sách bài' });
    expect(screen.getByTestId('workspace').textContent).toBe('bai-1');
    expect(within(list).getByRole('button', { name: /Bài 01/ }).textContent).toContain('Đạt');

    fireEvent.click(within(list).getByRole('button', { name: /Bài 02/ }));

    await waitFor(() => expect(screen.getByTestId('workspace').textContent).toBe('bai-2'));
    expect(screen.queryByRole('list', { name: 'Danh sách bài' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Danh sách bài \(2\)/ }));
    expect(screen.getByRole('list', { name: 'Danh sách bài' })).toBeTruthy();
  });

  it('mở từ nút "Mở bài" (có focus) thì vào thẳng bài đó, danh sách đóng sẵn', async () => {
    renderOverview('p2');
    await waitFor(() => expect(screen.getByTestId('workspace').textContent).toBe('bai-2'));
    expect(screen.queryByRole('list', { name: 'Danh sách bài' })).toBeNull();
  });
});
