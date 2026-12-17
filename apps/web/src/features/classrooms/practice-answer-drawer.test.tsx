import type { ReactNode } from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { App as AntdApp } from 'antd';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { ClassroomPracticeSet } from '@starter/shared';
import { apiRequest } from '../../services/api';
import { PracticeSessionRunner } from './practice-session-runner';

vi.mock('../../services/api', () => ({ apiRequest: vi.fn(), apiRequestBlob: vi.fn() }));
vi.mock('../../lib/supabase/config', () => ({ supabaseConfigured: false }));
vi.mock('../../providers/app-providers', () => ({ useColorMode: () => ({ mode: 'light' }) }));
vi.mock('../../providers/mascot-provider', () => ({
  useMascotActions: () => ({ celebrate: vi.fn(), react: vi.fn() }),
}));
vi.mock('../../components/common/code-editor', () => ({
  CodeEditor: ({
    value,
    onChange,
    options,
  }: {
    value?: string;
    onChange?: (val: string) => void;
    options?: { readOnly?: boolean };
  }) => (
    <textarea
      data-testid="mock-code-editor"
      readOnly={Boolean(options?.readOnly)}
      value={value ?? ''}
      onChange={(event) => onChange?.(event.target.value)}
    />
  ),
}));

const samplePracticeSet: ClassroomPracticeSet = {
  id: 'set-1',
  classroomId: 'c1',
  ownerId: 't1',
  title: 'Đề luyện tập Python',
  description: 'Mô tả đề',
  durationMinutes: 45,
  status: 'open',
  dueAt: null,
  maxAttempts: null,
  problemIds: ['p1'],
  problems: [],
  questions: [
    {
      id: 'q1',
      type: 'essay',
      title: 'Bài 1. Diện tích hình tròn',
      promptMd: 'Tính diện tích hình tròn',
      starterCode: 'r = 3\n',
      points: 1,
      sourceProblemId: 'p1',
    },
    {
      id: 'q2',
      type: 'mcq',
      promptMd: 'Toán tử lũy thừa trong Python là gì?',
      options: ['^', '**', '//', '%'],
      correctIndex: 1,
      explanation: 'Python dùng `**` để tính lũy thừa.',
      points: 1,
    },
  ],
  createdAt: '2026-12-17T00:00:00.000Z',
  updatedAt: '2026-12-17T00:00:00.000Z',
};

vi.mocked(apiRequest).mockImplementation(async (path: string) => {
  if (path === '/problems/p1') {
    return {
      success: true,
      data: {
        id: 'p1',
        slug: 'bai-1',
        title: 'Bài 1. Diện tích hình tròn',
        difficulty: 'easy',
        topic: 'Math',
        tags: [],
        status: 'published',
        visibility: 'classroom',
        ownerId: 't1',
        currentVersion: 1,
        publishedVersion: 1,
        updatedAt: '2026-12-17T00:00:00.000Z',
        contentMd: 'Tính diện tích',
        language: 'python',
        judgeMode: 'stdin',
        starterCode: 'r = 3\n',
        referenceCode: 'import math\nprint(round(math.pi * 9, 2))',
        teacherSolution: {
          format: 'markdown',
          fileName: 'bai-1.md',
          contentMd: '## Đáp án tham khảo\n\nDùng `math.pi * r ** 2`.',
        },
        tests: [{ visibility: 'sample', input: '', expected: '28.27', weight: 1 }],
        editable: true,
      },
    };
  }
  throw new Error(`unexpected ${path}`);
});

function renderRunner(canManage: boolean) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>
      <AntdApp>{children}</AntdApp>
    </QueryClientProvider>
  );
  return render(
    <PracticeSessionRunner
      classroomId="c1"
      practiceSet={samplePracticeSet}
      canManage={canManage}
      onExit={vi.fn()}
    />,
    { wrapper },
  );
}

describe('PracticeAnswerDrawer cho giáo viên', () => {
  afterEach(cleanup);

  beforeAll(() => {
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

  it('ẩn nút xem đáp án đối với học sinh', () => {
    renderRunner(false);
    expect(screen.queryByRole('button', { name: /Xem đáp án câu/ })).toBeNull();
  });

  it('mở đáp án bên phải không chặn gõ code và chuyển thẳng sang câu khác cho giáo viên', async () => {
    renderRunner(true);

    const btnQ1 = screen.getByRole('button', { name: 'Xem đáp án câu 1' });
    const btnQ2 = screen.getByRole('button', { name: 'Xem đáp án câu 2' });
    fireEvent.click(btnQ1);

    await waitFor(() => expect(screen.getByText(/Đáp án câu 1: Bài 1\. Diện tích hình tròn/)).toBeTruthy());
    await waitFor(() => expect(screen.getByText('Sao chép code đáp án')).toBeTruthy());

    // Không có mask chặn: giáo viên vẫn gõ trực tiếp vào editor câu 1 khi drawer đang mở.
    expect(document.querySelector('.ant-drawer-mask')).toBeNull();
    const editor = screen.getByTestId('mock-code-editor') as HTMLTextAreaElement;
    fireEvent.change(editor, { target: { value: 'print(28.27)' } });
    expect(editor.value).toBe('print(28.27)');

    // Chuyển thẳng sang đáp án câu 2 mà không cần đóng popup trước.
    fireEvent.click(btnQ2);
    await waitFor(() => expect(screen.getByText('Đáp án câu 2 (Trắc nghiệm)')).toBeTruthy());
    expect(screen.getByText('Đáp án đúng: B')).toBeTruthy();
  });
});
