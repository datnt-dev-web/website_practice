import type { ReactNode } from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { App as AntdApp } from 'antd';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { problemListQuerySchema } from '@starter/shared';
import { apiRequest } from '../../services/api';
import { buildProblemQueryParams, createEmptyProblemFilters } from './problem-filter-bar';
import { ProblemTopicSelect } from './problem-topic-select';
import { TeacherProblemManager } from './teacher-problem-manager';

vi.mock('../../services/api', () => ({ apiRequest: vi.fn() }));
vi.mock('../../lib/supabase/config', () => ({ supabaseConfigured: true }));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));

const apiRequestMock = vi.mocked(apiRequest);

describe('problemListQuerySchema & buildProblemQueryParams', () => {
  it('xác thực tham số lọc status và tạo URLSearchParams đầy đủ', () => {
    const parsed = problemListQuerySchema.parse({
      mine: 'true',
      search: 'sap xep',
      topic: 'Sắp xếp',
      difficulty: 'medium',
      status: 'draft',
      sortBy: 'order_asc',
      page: 2,
    });
    expect(parsed.status).toBe('draft');

    const params = buildProblemQueryParams(
      { ...createEmptyProblemFilters(), search: 'bai 1', topic: 'Mảng', difficulty: 'easy', status: 'published', sortBy: 'order_asc', page: 2 },
      { mine: 'true', unassignedClassroom: 'true', pageSize: '12' },
    );
    expect(params.get('mine')).toBe('true');
    expect(params.get('unassignedClassroom')).toBe('true');
    expect(params.get('search')).toBe('bai 1');
    expect(params.get('topic')).toBe('Mảng');
    expect(params.get('difficulty')).toBe('easy');
    expect(params.get('status')).toBe('published');
    expect(params.get('sortBy')).toBe('order_asc');
    expect(params.get('page')).toBe('2');
  });
});

describe('TeacherProblemManager bộ lọc', () => {
  afterEach(() => {
    cleanup();
    apiRequestMock.mockReset();
    window.localStorage.clear();
  });

  beforeAll(() => {
    process.env.NEXT_PUBLIC_API_URL = 'http://api.test';
    globalThis.ResizeObserver = class {
      observe() {}
      unobserve() {}
      disconnect() {}
    };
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

  it('hiển thị bộ lọc tìm kiếm, chủ đề gốc, độ khó, trạng thái, sắp xếp ở tab Kho bài chưa gán lớp', async () => {
    apiRequestMock.mockImplementation(async (path: string) => {
      if (path === '/auth/me') {
        return { success: true, data: { id: 't1', email: 't1@example.com', role: 'member', roles: ['teacher'] } };
      }
      if (path === '/classrooms') {
        return { success: true, data: [] };
      }
      if (path.startsWith('/problems/topics')) {
        return { success: true, data: ['Sắp xếp', 'Tìm kiếm'] };
      }
      if (path.startsWith('/problems?')) {
        return { success: true, data: { items: [], total: 0, page: 1, pageSize: 12 } };
      }
      throw new Error(`unexpected ${path}`);
    });

    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={client}>
        <AntdApp>{children}</AntdApp>
      </QueryClientProvider>
    );

    render(<TeacherProblemManager />, { wrapper });

    const searchInput = await screen.findByLabelText('Tìm bài chưa gán lớp');
    expect(screen.getByLabelText('Lọc theo chủ đề gốc')).toBeTruthy();
    expect(screen.getByLabelText('Lọc theo độ khó')).toBeTruthy();
    expect(screen.getByLabelText('Lọc theo trạng thái')).toBeTruthy();
    expect(screen.getByLabelText('Sắp xếp bài tập')).toBeTruthy();

    fireEvent.change(searchInput, { target: { value: 'nhi phan' } });
    fireEvent.keyDown(searchInput, { key: 'Enter', code: 'Enter' });

    await waitFor(() => {
      expect(
        apiRequestMock.mock.calls.some(
          ([path]) => typeof path === 'string' && path.includes('unassignedClassroom=true') && path.includes('search=nhi+phan'),
        ),
      ).toBe(true);
    });
  });

  it('bộ lọc chỉ cho chọn chủ đề hiện có, chỉ màn tạo bài tập mới cho phép thêm chủ đề mới', async () => {
    apiRequestMock.mockImplementation(async (path: string) => {
      if (path.startsWith('/problems/topics')) {
        return { success: true, data: ['Sắp xếp', 'Tìm kiếm'] };
      }
      throw new Error(`unexpected ${path}`);
    });

    const onChangeFilter = vi.fn();
    const onChangeStudio = vi.fn();
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={client}>
        <AntdApp>{children}</AntdApp>
      </QueryClientProvider>
    );

    render(
      <div>
        <ProblemTopicSelect value="" onChange={onChangeFilter} mineOnly ariaLabel="Bộ lọc chủ đề" />
        <ProblemTopicSelect value="Sắp xếp" onChange={onChangeStudio} allowCreate ariaLabel="Chủ đề tạo bài" />
      </div>,
      { wrapper },
    );

    const filterCombobox = await screen.findByLabelText('Bộ lọc chủ đề');
    fireEvent.mouseDown(filterCombobox);

    expect(await screen.findByRole('option', { name: 'Sắp xếp' })).toBeTruthy();
    expect(screen.queryByLabelText('Tên chủ đề mới')).toBeNull();

    const studioCombobox = screen.getByLabelText('Chủ đề tạo bài');
    fireEvent.mouseDown(studioCombobox);

    const newTopicInput = await screen.findByLabelText('Tên chủ đề mới');
    fireEvent.change(newTopicInput, { target: { value: 'Đệ quy' } });
    fireEvent.click(screen.getByRole('button', { name: 'Thêm' }));

    expect(onChangeStudio).toHaveBeenCalledWith('Đệ quy');
    expect(window.localStorage.getItem('problem-custom-topics')).toContain('Đệ quy');
  });
});
