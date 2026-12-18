'use client';

import { useEffect, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Button, Divider, Input, Select } from 'antd';
import { apiRequest } from '../../services/api';

/**
 * Ô chọn chủ đề bài tập dùng chung cho bộ lọc và trình biên tập bài tập:
 * gộp danh sách chủ đề từ máy chủ với các chủ đề vừa thêm ở trình duyệt
 * và cho phép tạo nhanh chủ đề mới ngay trong dropdown.
 */
const CUSTOM_TOPICS_STORAGE_KEY = 'problem-custom-topics';
const CUSTOM_TOPICS_CHANGE_EVENT = 'problem-custom-topics-change';

function normalizeTopicList(values: string[]): string[] {
  const uniqueByLower = new Map<string, string>();
  for (const raw of values) {
    const trimmed = raw.trim();
    if (!trimmed) continue;
    const key = trimmed.toLocaleLowerCase('vi');
    if (!uniqueByLower.has(key)) {
      uniqueByLower.set(key, trimmed);
    }
  }
  return [...uniqueByLower.values()].sort((a, b) => a.localeCompare(b, 'vi'));
}

function readCustomTopics(): string[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(CUSTOM_TOPICS_STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return normalizeTopicList(parsed.filter((item): item is string => typeof item === 'string'));
  } catch {
    return [];
  }
}

function writeCustomTopics(topics: string[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(CUSTOM_TOPICS_STORAGE_KEY, JSON.stringify(normalizeTopicList(topics)));
    window.dispatchEvent(new Event(CUSTOM_TOPICS_CHANGE_EVENT));
  } catch {
    // Bỏ qua khi trình duyệt chặn localStorage (ví dụ chế độ riêng tư hạn chế).
  }
}

export function ProblemTopicSelect({
  value,
  onChange,
  mineOnly = false,
  classroomId,
  unassignedClassroom = false,
  allowCreate = false,
  allowClear = true,
  placeholder = allowCreate ? 'Chọn hoặc thêm chủ đề' : 'Lọc theo chủ đề',
  ariaLabel = 'Chủ đề bài tập',
  width = '100%',
}: {
  value: string;
  onChange: (nextTopic: string) => void;
  mineOnly?: boolean;
  classroomId?: string | undefined;
  unassignedClassroom?: boolean;
  allowCreate?: boolean;
  allowClear?: boolean;
  placeholder?: string;
  ariaLabel?: string;
  width?: number | string;
}) {
  const [customTopics, setCustomTopics] = useState<string[]>(() => readCustomTopics());
  const [searchValue, setSearchValue] = useState('');
  const [newTopicInput, setNewTopicInput] = useState('');
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const syncCustomTopics = () => setCustomTopics(readCustomTopics());
    window.addEventListener(CUSTOM_TOPICS_CHANGE_EVENT, syncCustomTopics);
    window.addEventListener('storage', syncCustomTopics);
    return () => {
      window.removeEventListener(CUSTOM_TOPICS_CHANGE_EVENT, syncCustomTopics);
      window.removeEventListener('storage', syncCustomTopics);
    };
  }, []);

  const topicQueryString = useMemo(() => {
    const params = new URLSearchParams();
    if (mineOnly) params.set('mine', 'true');
    if (classroomId) params.set('classroomId', classroomId);
    if (unassignedClassroom) params.set('unassignedClassroom', 'true');
    return params.toString();
  }, [classroomId, mineOnly, unassignedClassroom]);

  const topicsQuery = useQuery({
    queryKey: ['problem-topics', topicQueryString],
    queryFn: async () => {
      const suffix = topicQueryString ? `?${topicQueryString}` : '';
      const response = await apiRequest<string[]>(`/problems/topics${suffix}`);
      return response.data ?? [];
    },
    staleTime: 60_000,
  });

  const allTopics = useMemo(() => {
    const merged = allowCreate
      ? [...(topicsQuery.data ?? []), ...customTopics]
      : [...(topicsQuery.data ?? [])];
    if (value.trim()) merged.push(value.trim());
    return normalizeTopicList(merged);
  }, [allowCreate, customTopics, topicsQuery.data, value]);

  const options = useMemo(
    () => allTopics.map((topic) => ({ value: topic, label: topic })),
    [allTopics],
  );

  const findExistingTopic = (candidate: string) => {
    const normalized = candidate.trim().toLocaleLowerCase('vi');
    return allTopics.find((item) => item.toLocaleLowerCase('vi') === normalized);
  };

  const addAndSelectTopic = (rawTopic: string) => {
    const trimmed = rawTopic.trim().slice(0, 80);
    if (!trimmed) return;

    const existing = findExistingTopic(trimmed);
    const chosen = existing ?? trimmed;
    if (!existing) {
      const nextCustom = normalizeTopicList([...customTopics, chosen]);
      setCustomTopics(nextCustom);
      writeCustomTopics(nextCustom);
    }

    setNewTopicInput('');
    setSearchValue('');
    setOpen(false);
    onChange(chosen);
  };

  const trimmedSearch = searchValue.trim().slice(0, 80);
  const canQuickAddFromSearch = allowCreate && Boolean(trimmedSearch) && !findExistingTopic(trimmedSearch);
  const normalizedValue = value.trim();

  return (
    <Select<string>
      open={open}
      onOpenChange={setOpen}
      showSearch
      allowClear={allowClear}
      loading={topicsQuery.isLoading}
      value={normalizedValue || null}
      searchValue={searchValue}
      onSearch={setSearchValue}
      placeholder={placeholder}
      aria-label={ariaLabel}
      popupMatchSelectWidth={false}
      styles={{ popup: { root: { minWidth: 240 } } }}
      style={{ width }}
      options={options}
      filterOption={(input, option) =>
        String(option?.label ?? '')
          .toLocaleLowerCase('vi')
          .includes(input.trim().toLocaleLowerCase('vi'))
      }
      notFoundContent={
        canQuickAddFromSearch ? (
          <div style={{ padding: '4px 8px' }}>
            <Button
              type="dashed"
              size="small"
              block
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => addAndSelectTopic(trimmedSearch)}
            >
              + Thêm chủ đề &ldquo;{trimmedSearch}&rdquo;
            </Button>
          </div>
        ) : (
          <span style={{ color: '#94a3b8', fontSize: 12 }}>Chưa có chủ đề phù hợp</span>
        )
      }
      onChange={(nextValue) => {
        setSearchValue('');
        onChange(typeof nextValue === 'string' ? nextValue.trim() : '');
      }}
      popupRender={(menu) => {
        if (!allowCreate) return menu;
        return (
          <div>
            {menu}
            {canQuickAddFromSearch && options.some((option) =>
              option.label.toLocaleLowerCase('vi').includes(trimmedSearch.toLocaleLowerCase('vi')),
            ) ? (
              <div style={{ padding: '4px 8px 0' }}>
                <Button
                  type="dashed"
                  size="small"
                  block
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => addAndSelectTopic(trimmedSearch)}
                >
                  + Thêm chủ đề &ldquo;{trimmedSearch}&rdquo;
                </Button>
              </div>
            ) : null}
            <Divider style={{ margin: '6px 0' }} />
            <div
              onMouseDown={(event) => event.stopPropagation()}
              style={{ display: 'flex', gap: 8, padding: '0 8px 6px' }}
            >
              <Input
                size="small"
                maxLength={80}
                value={newTopicInput}
                placeholder="Nhập chủ đề mới..."
                aria-label="Tên chủ đề mới"
                onChange={(event) => setNewTopicInput(event.target.value)}
                onKeyDown={(event) => {
                  event.stopPropagation();
                  if (event.key === 'Enter') {
                    event.preventDefault();
                    addAndSelectTopic(newTopicInput);
                  }
                }}
              />
              <Button
                size="small"
                type="primary"
                disabled={!newTopicInput.trim()}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => addAndSelectTopic(newTopicInput)}
              >
                Thêm
              </Button>
            </div>
          </div>
        );
      }}
    />
  );
}
