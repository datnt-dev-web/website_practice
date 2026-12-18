'use client';

/**
 * Thanh bộ lọc dùng chung cho danh sách bài tập: hỗ trợ tìm kiếm có debounce, lọc chủ đề gốc,
 * độ khó, trạng thái, sắp xếp và đặt lại nhanh bộ lọc.
 */

import { useEffect, useState } from 'react';
import { Button, Input, Select, Space } from 'antd';
import { RotateCcw } from 'lucide-react';
import type { ProblemSummary } from '@starter/shared';

export const PROBLEM_DIFFICULTY_NAMES: Record<ProblemSummary['difficulty'], string> = {
  easy: 'Dễ',
  medium: 'Trung bình',
  hard: 'Nâng cao',
};

export const PROBLEM_STATUS_NAMES: Record<ProblemSummary['status'], string> = {
  draft: 'Bản nháp',
  published: 'Đã xuất bản',
  archived: 'Đã lưu trữ',
};

export const PROBLEM_SORT_OPTIONS = [
  { value: 'order_asc', label: 'Thứ tự bài (tăng dần)' },
  { value: 'order_desc', label: 'Thứ tự bài (giảm dần)' },
  { value: 'updated_desc', label: 'Mới cập nhật' },
  { value: 'difficulty_asc', label: 'Độ khó (Dễ → Khó)' },
  { value: 'difficulty_desc', label: 'Độ khó (Khó → Dễ)' },
];

export type ProblemFilterState = {
  search: string;
  topic: string;
  difficulty: string;
  status: string;
  sortBy: string;
  page: number;
};

/** Tạo trạng thái bộ lọc mặc định ở trang 1. */
export function createEmptyProblemFilters(): ProblemFilterState {
  return {
    search: '',
    topic: '',
    difficulty: '',
    status: '',
    sortBy: '',
    page: 1,
  };
}

/** Chuyển trạng thái bộ lọc và tham số ngữ cảnh sang URLSearchParams gửi lên API `/problems`. */
export function buildProblemQueryParams(
  filters: ProblemFilterState,
  base: Record<string, string | undefined>,
): URLSearchParams {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(base)) {
    if (value) params.set(key, value);
  }
  if (filters.search.trim()) params.set('search', filters.search.trim());
  if (filters.topic.trim()) params.set('topic', filters.topic.trim());
  if (filters.difficulty) params.set('difficulty', filters.difficulty);
  if (filters.status) params.set('status', filters.status);
  if (filters.sortBy) params.set('sortBy', filters.sortBy);
  if (filters.page > 1) params.set('page', String(filters.page));
  return params;
}

/** Thanh công cụ lọc bài tập theo từ khóa, chủ đề gốc, độ khó, trạng thái và thứ tự sắp xếp. */
export function ProblemFilterBar({
  value,
  onChange,
  showTopicInput = true,
  includeArchivedStatus = true,
  searchPlaceholder = 'Tìm tên hoặc mã bài...',
  searchAriaLabel = 'Tìm kiếm bài tập',
}: {
  value: ProblemFilterState;
  onChange: (next: ProblemFilterState) => void;
  showTopicInput?: boolean;
  includeArchivedStatus?: boolean;
  searchPlaceholder?: string;
  searchAriaLabel?: string;
}) {
  const [searchDraft, setSearchDraft] = useState(value.search);
  const [topicDraft, setTopicDraft] = useState(value.topic);

  useEffect(() => {
    const trimmed = searchDraft.trim();
    if (trimmed === value.search) return;
    const timer = window.setTimeout(() => {
      onChange({ ...value, search: trimmed, page: 1 });
    }, 250);
    return () => window.clearTimeout(timer);
  }, [onChange, searchDraft, value]);

  useEffect(() => {
    if (!showTopicInput) return;
    const trimmed = topicDraft.trim();
    if (trimmed === value.topic) return;
    const timer = window.setTimeout(() => {
      onChange({ ...value, topic: trimmed, page: 1 });
    }, 250);
    return () => window.clearTimeout(timer);
  }, [onChange, showTopicInput, topicDraft, value]);

  const statusEntries = (Object.entries(PROBLEM_STATUS_NAMES) as Array<[ProblemSummary['status'], string]>).filter(
    ([status]) => includeArchivedStatus || status !== 'archived',
  );

  const hasActiveFilter = Boolean(
    value.search || (showTopicInput && value.topic) || value.difficulty || value.status || value.sortBy,
  );

  return (
    <Space wrap style={{ marginBottom: 16, width: '100%' }}>
      <Input.Search
        allowClear
        value={searchDraft}
        placeholder={searchPlaceholder}
        aria-label={searchAriaLabel}
        onChange={(event) => setSearchDraft(event.target.value)}
        onSearch={(next) => {
          const trimmed = next.trim();
          setSearchDraft(trimmed);
          onChange({ ...value, search: trimmed, page: 1 });
        }}
        style={{ width: 240 }}
      />
      {showTopicInput ? (
        <Input
          allowClear
          value={topicDraft}
          placeholder="Lọc chủ đề gốc..."
          aria-label="Lọc theo chủ đề gốc"
          onChange={(event) => setTopicDraft(event.target.value)}
          style={{ width: 180 }}
        />
      ) : null}
      <Select
        allowClear
        placeholder="Độ khó"
        aria-label="Lọc theo độ khó"
        value={value.difficulty || undefined}
        onChange={(next) => onChange({ ...value, difficulty: next ?? '', page: 1 })}
        style={{ width: 140 }}
        options={Object.entries(PROBLEM_DIFFICULTY_NAMES).map(([k, label]) => ({ value: k, label }))}
      />
      <Select
        allowClear
        placeholder="Trạng thái"
        aria-label="Lọc theo trạng thái"
        value={value.status || undefined}
        onChange={(next) => onChange({ ...value, status: next ?? '', page: 1 })}
        style={{ width: 150 }}
        options={statusEntries.map(([k, label]) => ({ value: k, label }))}
      />
      <Select
        allowClear
        placeholder="Sắp xếp"
        aria-label="Sắp xếp bài tập"
        value={value.sortBy || undefined}
        onChange={(next) => onChange({ ...value, sortBy: next ?? '', page: 1 })}
        style={{ width: 195 }}
        options={PROBLEM_SORT_OPTIONS}
      />
      {hasActiveFilter ? (
        <Button
          icon={<RotateCcw size={14} />}
          onClick={() => {
            setSearchDraft('');
            setTopicDraft('');
            onChange(createEmptyProblemFilters());
          }}
        >
          Xóa bộ lọc
        </Button>
      ) : null}
    </Space>
  );
}
