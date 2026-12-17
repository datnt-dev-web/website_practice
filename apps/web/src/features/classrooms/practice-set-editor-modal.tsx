'use client';

/**
 * Modal tạo và chỉnh sửa đề luyện tập hỗn hợp (trắc nghiệm + tự luận/lập trình)
 * với khung câu hỏi mẫu, xem trước Markdown và nhập nhanh bài từ kho lớp.
 */

import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  Alert,
  App,
  Button,
  Card,
  Divider,
  Empty,
  Input,
  InputNumber,
  Modal,
  Radio,
  Segmented,
  Select,
  Space,
  Tag,
  Tooltip,
  Typography,
  Upload,
} from 'antd';
import { ArrowDown, ArrowUp, BookOpen, Code2, Download, Eye, ListChecks, Plus, Trash2, Upload as UploadIcon } from 'lucide-react';
import type {
  ClassroomPracticeInput,
  ClassroomPracticeSet,
  PracticeEssayQuestion,
  PracticeMcqQuestion,
  PracticeQuestion,
  ProblemDetail,
  ProblemPage,
} from '@starter/shared';
import { apiRequest } from '../../services/api';
import { CodeEditor } from '../../components/common/code-editor';
import { MarkdownView } from '../../components/common/markdown-view';
import { useColorMode } from '../../providers/app-providers';
import { parsePracticeSetImportJson, serializePracticeSetExportJson } from './practice-set-json';
import styles from './classroom-practice-tab.module.css';

const OPTION_LETTERS = ['A', 'B', 'C', 'D', 'E', 'F'];

type PreviewMode = 'edit' | 'split' | 'preview';

function createEmptyMcq(): PracticeMcqQuestion {
  return {
    id: crypto.randomUUID(),
    type: 'mcq',
    promptMd: '',
    options: ['', '', '', ''],
    correctIndex: 0,
    explanation: '',
    points: 1,
  };
}

function createEmptyEssay(): PracticeEssayQuestion {
  return {
    id: crypto.randomUUID(),
    type: 'essay',
    title: '',
    promptMd: '',
    starterCode: '# Viết lời giải Python tại đây\n',
    points: 2,
    sourceProblemId: null,
  };
}

function toEditableQuestions(practiceSet?: ClassroomPracticeSet | null | undefined): PracticeQuestion[] {
  if (!practiceSet) return [];
  return practiceSet.questions.map((question) => {
    if (question.type === 'mcq') {
      return {
        id: question.id,
        type: 'mcq',
        promptMd: question.promptMd,
        options: [...question.options],
        correctIndex: question.correctIndex ?? 0,
        explanation: question.explanation ?? '',
        points: question.points,
      };
    }
    return {
      id: question.id,
      type: 'essay',
      title: question.title,
      promptMd: question.promptMd,
      starterCode: question.starterCode,
      points: question.points,
      sourceProblemId: question.sourceProblemId,
    };
  });
}

function MarkdownFieldWithPreview({
  label,
  value,
  onChange,
  placeholder,
  rows = 5,
}: {
  label: string;
  value: string;
  onChange: (next: string) => void;
  placeholder: string;
  rows?: number;
}) {
  const [viewMode, setViewMode] = useState<PreviewMode>('split');

  return (
    <Space orientation="vertical" size={8} style={{ width: '100%' }}>
      <Space style={{ width: '100%', justifyContent: 'space-between' }} wrap>
        <Typography.Text strong>{label}</Typography.Text>
        <Segmented<PreviewMode>
          size="small"
          value={viewMode}
          onChange={(next) => setViewMode(next)}
          options={[
            { label: 'Soạn thảo', value: 'edit' },
            { label: 'Song song', value: 'split' },
            { label: 'Xem trước', value: 'preview', icon: <Eye size={13} /> },
          ]}
        />
      </Space>
      <div className={viewMode === 'split' ? styles.splitPreview : undefined}>
        {viewMode !== 'preview' ? (
          <Input.TextArea
            value={value}
            onChange={(event) => onChange(event.target.value)}
            rows={rows}
            placeholder={placeholder}
          />
        ) : null}
        {viewMode !== 'edit' ? (
          <Card size="small" styles={{ body: { minHeight: rows * 22 + 12, padding: 12 } }}>
            {value.trim() ? (
              <MarkdownView source={value} />
            ) : (
              <Typography.Text type="secondary">Bản xem trước Markdown sẽ hiển thị tại đây.</Typography.Text>
            )}
          </Card>
        ) : null}
      </div>
    </Space>
  );
}

function toLocalDatetimeInput(iso?: string | null): string {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function PracticeSetEditorForm({
  classroomId,
  initialSet,
  busy,
  onCancel,
  onSubmit,
}: {
  classroomId: string;
  initialSet?: ClassroomPracticeSet | null | undefined;
  busy: boolean;
  onCancel: () => void;
  onSubmit: (input: ClassroomPracticeInput) => void;
}) {
  const { message } = App.useApp();
  const { mode } = useColorMode();
  const [title, setTitle] = useState(initialSet?.title ?? '');
  const [description, setDescription] = useState(initialSet?.description ?? '');
  const [durationMinutes, setDurationMinutes] = useState(initialSet?.durationMinutes ?? 45);
  const [status, setStatus] = useState<'open' | 'closed'>(initialSet?.status ?? 'open');
  const [dueAtLocal, setDueAtLocal] = useState(() => toLocalDatetimeInput(initialSet?.dueAt));
  const [maxAttempts, setMaxAttempts] = useState<number | null>(initialSet?.maxAttempts ?? null);
  const [questions, setQuestions] = useState<PracticeQuestion[]>(() => toEditableQuestions(initialSet));
  const [selectedImportSlug, setSelectedImportSlug] = useState<string | undefined>(undefined);
  const [importingProblem, setImportingProblem] = useState(false);

  const bankProblems = useQuery({
    queryKey: ['classroom-practice-options', classroomId],
    queryFn: () => apiRequest<ProblemPage>(`/problems?classroomId=${classroomId}&pageSize=50`),
  });

  const bankOptions = (bankProblems.data?.data.items ?? []).map((item) => ({
    value: item.slug,
    label: `${item.title} (${item.topic})`,
  }));
  const allowedClassroomProblemIds = new Set((bankProblems.data?.data.items ?? []).map((item) => item.id));

  function updateQuestion(index: number, updater: (current: PracticeQuestion) => PracticeQuestion) {
    setQuestions((prev) => prev.map((item, idx) => (idx === index ? updater(item) : item)));
  }

  function moveQuestion(index: number, direction: -1 | 1) {
    const target = index + direction;
    if (target < 0 || target >= questions.length) return;
    setQuestions((prev) => {
      const next = [...prev];
      const [picked] = next.splice(index, 1);
      if (!picked) return prev;
      next.splice(target, 0, picked);
      return next;
    });
  }

  function removeQuestion(index: number) {
    setQuestions((prev) => prev.filter((_, idx) => idx !== index));
  }

  async function importFromClassroomBank() {
    if (!selectedImportSlug) return;
    setImportingProblem(true);
    try {
      const response = await apiRequest<ProblemDetail>(`/problems/${encodeURIComponent(selectedImportSlug)}`);
      const detail = response.data;
      setQuestions((prev) => [
        ...prev,
        {
          id: crypto.randomUUID(),
          type: 'essay',
          title: detail.title,
          promptMd: detail.contentMd,
          starterCode: detail.starterCode || '# Viết lời giải Python tại đây\n',
          points: 3,
          sourceProblemId: detail.id,
        },
      ]);
      setSelectedImportSlug(undefined);
      message.success(`Đã thêm bài "${detail.title}" vào bộ câu hỏi tự luận.`);
    } catch (error) {
      message.error(error instanceof Error ? error.message : 'Không tải được nội dung bài tập.');
    } finally {
      setImportingProblem(false);
    }
  }

  function buildValidatedInput(): ClassroomPracticeInput | null {
    const trimmedTitle = title.trim();
    if (trimmedTitle.length < 2) {
      message.warning('Tên đề luyện tập cần ít nhất 2 ký tự.');
      return null;
    }

    const preservedProblemIds = questions.length === 0 ? (initialSet?.problemIds ?? []) : [];
    if (questions.length === 0 && preservedProblemIds.length === 0) {
      message.warning('Hãy thêm ít nhất 1 câu trắc nghiệm hoặc tự luận.');
      return null;
    }

    for (let i = 0; i < questions.length; i += 1) {
      const q = questions[i];
      if (!q) continue;
      const numberLabel = `Câu ${i + 1}`;
      if (q.type === 'mcq') {
        if (!q.promptMd.trim()) {
          message.warning(`${numberLabel} (Trắc nghiệm): vui lòng nhập nội dung câu hỏi.`);
          return null;
        }
        const trimmedOptions = q.options.map((opt) => opt.trim());
        if (trimmedOptions.length < 2 || trimmedOptions.some((opt) => !opt)) {
          message.warning(`${numberLabel} (Trắc nghiệm): tất cả lựa chọn phải có nội dung.`);
          return null;
        }
        if (q.correctIndex < 0 || q.correctIndex >= trimmedOptions.length) {
          message.warning(`${numberLabel} (Trắc nghiệm): hãy chọn đáp án đúng hợp lệ.`);
          return null;
        }
      } else {
        if (!q.title.trim()) {
          message.warning(`${numberLabel} (Tự luận): vui lòng nhập tiêu đề câu hỏi.`);
          return null;
        }
        if (!q.promptMd.trim()) {
          message.warning(`${numberLabel} (Tự luận): vui lòng nhập đề bài.`);
          return null;
        }
      }
    }

    const sanitizedQuestions: PracticeQuestion[] = questions.map((q) =>
      q.type === 'mcq'
        ? {
            ...q,
            promptMd: q.promptMd.trim(),
            options: q.options.map((opt) => opt.trim()),
            explanation: q.explanation.trim(),
          }
        : {
            ...q,
            title: q.title.trim(),
            promptMd: q.promptMd.trim(),
          },
    );

    const linkedProblemIds = sanitizedQuestions
      .filter((q): q is PracticeEssayQuestion => q.type === 'essay' && Boolean(q.sourceProblemId))
      .map((q) => q.sourceProblemId as string);

    let dueAtIso: string | null = null;
    if (dueAtLocal.trim()) {
      const parsed = new Date(dueAtLocal);
      if (Number.isNaN(parsed.getTime())) {
        message.warning('Hạn nộp không hợp lệ.');
        return null;
      }
      dueAtIso = parsed.toISOString();
    }

    return {
      title: trimmedTitle,
      description: description.trim(),
      durationMinutes,
      status,
      dueAt: dueAtIso,
      maxAttempts,
      problemIds: linkedProblemIds.length > 0 ? [...new Set(linkedProblemIds)] : preservedProblemIds,
      questions: sanitizedQuestions,
    };
  }

  function handleSave() {
    const payload = buildValidatedInput();
    if (!payload) return;
    onSubmit(payload);
  }

  async function handleImportJsonFile(file: File) {
    if (!/\.json$/i.test(file.name) || file.size > 1024 * 1024) {
      message.error('Chỉ nhận tệp .json tối đa 1 MB.');
      return Upload.LIST_IGNORE;
    }
    try {
      const rawText = new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer());
      const imported = parsePracticeSetImportJson(rawText, allowedClassroomProblemIds);
      setTitle(imported.title);
      setDescription(imported.description);
      setDurationMinutes(imported.durationMinutes);
      setStatus(imported.status);
      setDueAtLocal(toLocalDatetimeInput(imported.dueAt));
      setMaxAttempts(imported.maxAttempts ?? null);
      setQuestions(imported.questions);
      message.success(`Đã nhập ${imported.questions.length} câu hỏi từ "${file.name}".`);
    } catch (error) {
      message.error(error instanceof Error ? error.message : 'Không đọc được tệp JSON đề luyện tập.');
    }
    return Upload.LIST_IGNORE;
  }

  function handleExportJson() {
    const payload = buildValidatedInput();
    if (!payload) return;
    const blob = new Blob([serializePracticeSetExportJson(payload)], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${payload.title.toLowerCase().replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '') || 'de-luyen-tap'}.json`;
    link.click();
    URL.revokeObjectURL(url);
  }

  const mcqCount = questions.filter((q) => q.type === 'mcq').length;
  const essayCount = questions.filter((q) => q.type === 'essay').length;
  const totalPoints = questions.reduce((acc, q) => acc + q.points, 0);

  return (
    <Space orientation="vertical" size={16} style={{ width: '100%' }}>
      <Card
        size="small"
        title="Thông tin chung của đề"
        extra={
          <Space size={8} wrap>
            <Upload accept=".json,application/json" showUploadList={false} beforeUpload={handleImportJsonFile}>
              <Button size="small" icon={<UploadIcon size={14} />}>
                Nhập đề (.json)
              </Button>
            </Upload>
            <Button size="small" icon={<Download size={14} />} onClick={handleExportJson}>
              Xuất đề (.json)
            </Button>
          </Space>
        }
      >
        <Space orientation="vertical" size={12} style={{ width: '100%' }}>
          <div>
            <Typography.Text strong>Tên đề luyện tập *</Typography.Text>
            <Input
              style={{ marginTop: 4 }}
              maxLength={160}
              value={title}
              onChange={(event) => setTitle(event.target.value)}
              placeholder="Ví dụ: Đề ôn tập Thuật toán sắp xếp - Tuần 4"
            />
          </div>
          <div>
            <Typography.Text strong>Hướng dẫn / Mô tả</Typography.Text>
            <Input.TextArea
              style={{ marginTop: 4 }}
              rows={2}
              maxLength={1000}
              value={description}
              onChange={(event) => setDescription(event.target.value)}
              placeholder="Ghi chú cấu trúc đề, quy định thời gian làm bài..."
            />
          </div>
          <Space wrap size={16}>
            <div>
              <Typography.Text strong style={{ display: 'block', marginBottom: 4 }}>Thời lượng (phút)</Typography.Text>
              <InputNumber
                min={5}
                max={240}
                value={durationMinutes}
                onChange={(val) => setDurationMinutes(typeof val === 'number' ? val : 45)}
              />
            </div>
            <div>
              <Typography.Text strong style={{ display: 'block', marginBottom: 4 }}>Trạng thái</Typography.Text>
              <Select
                style={{ width: 150 }}
                value={status}
                onChange={(val) => setStatus(val)}
                options={[
                  { value: 'open', label: 'Đang mở' },
                  { value: 'closed', label: 'Đã đóng' },
                ]}
              />
            </div>
            <div>
              <Typography.Text strong style={{ display: 'block', marginBottom: 4 }}>Hạn nộp (tùy chọn)</Typography.Text>
              <Input
                type="datetime-local"
                value={dueAtLocal}
                onChange={(event) => setDueAtLocal(event.target.value)}
                style={{ width: 220 }}
              />
            </div>
            <div>
              <Typography.Text strong style={{ display: 'block', marginBottom: 4 }}>Số lần làm tối đa</Typography.Text>
              <InputNumber
                min={1}
                max={20}
                value={maxAttempts}
                placeholder="Không giới hạn"
                onChange={(val) => setMaxAttempts(typeof val === 'number' ? val : null)}
                style={{ width: 150 }}
              />
            </div>
            <div>
              <Typography.Text strong style={{ display: 'block', marginBottom: 4 }}>Tổng quan bộ câu hỏi</Typography.Text>
              <Space size={6}>
                <Tag color="blue">{mcqCount} trắc nghiệm</Tag>
                <Tag color="purple">{essayCount} tự luận</Tag>
                <Tag color="green">{totalPoints} điểm</Tag>
              </Space>
            </div>
          </Space>
        </Space>
      </Card>

      <Card size="small" title="Thêm nhanh câu hỏi theo khung mẫu">
        <Space orientation="vertical" size={12} style={{ width: '100%' }}>
          <Space wrap>
            <Button
              type="primary"
              icon={<ListChecks size={15} />}
              onClick={() => setQuestions((prev) => [...prev, createEmptyMcq()])}
            >
              + Khung Trắc nghiệm (A/B/C/D)
            </Button>
            <Button
              icon={<Code2 size={15} />}
              onClick={() => setQuestions((prev) => [...prev, createEmptyEssay()])}
            >
              + Khung Tự luận / Lập trình (Markdown + IDE)
            </Button>
          </Space>
          <Space.Compact style={{ width: '100%' }}>
            <Select
              allowClear
              showSearch
              optionFilterProp="label"
              loading={bankProblems.isLoading}
              value={selectedImportSlug}
              onChange={(val) => setSelectedImportSlug(val)}
              options={bankOptions}
              placeholder="Hoặc chọn nhanh bài từ Kho bài tập của lớp để đưa vào phần Tự luận..."
              style={{ width: '100%' }}
            />
            <Button
              icon={<BookOpen size={15} />}
              loading={importingProblem}
              disabled={!selectedImportSlug}
              onClick={() => {
                void importFromClassroomBank();
              }}
            >
              Lấy vào đề
            </Button>
          </Space.Compact>
        </Space>
      </Card>

      {questions.length === 0 ? (
        <Card>
          <Empty description="Chưa có câu hỏi nào. Hãy bấm nút '+ Khung Trắc nghiệm' hoặc '+ Khung Tự luận / Lập trình' ở trên để bắt đầu soạn đề." />
        </Card>
      ) : (
        <Space orientation="vertical" size={14} style={{ width: '100%' }}>
          {questions.map((question, idx) => (
            <Card
              key={question.id}
              size="small"
              title={
                <Space wrap>
                  <Typography.Text strong>Câu {idx + 1}</Typography.Text>
                  <Tag color={question.type === 'mcq' ? 'blue' : 'purple'}>
                    {question.type === 'mcq' ? 'Trắc nghiệm' : 'Tự luận / Lập trình'}
                  </Tag>
                  <Tag>{question.points} điểm</Tag>
                </Space>
              }
              extra={
                <Space size={4}>
                  <Tooltip title="Đưa lên trên">
                    <Button
                      size="small"
                      icon={<ArrowUp size={13} />}
                      disabled={idx === 0}
                      onClick={() => moveQuestion(idx, -1)}
                    />
                  </Tooltip>
                  <Tooltip title="Đưa xuống dưới">
                    <Button
                      size="small"
                      icon={<ArrowDown size={13} />}
                      disabled={idx === questions.length - 1}
                      onClick={() => moveQuestion(idx, 1)}
                    />
                  </Tooltip>
                  <Tooltip title="Xóa câu hỏi này">
                    <Button
                      size="small"
                      danger
                      icon={<Trash2 size={13} />}
                      onClick={() => removeQuestion(idx)}
                    />
                  </Tooltip>
                </Space>
              }
            >
              {question.type === 'mcq' ? (
                <Space orientation="vertical" size={12} style={{ width: '100%' }}>
                  <MarkdownFieldWithPreview
                    label="Nội dung câu hỏi (hỗ trợ Markdown)"
                    value={question.promptMd}
                    rows={4}
                    placeholder="Ví dụ: Độ phức tạp thời gian trung bình của thuật toán **Quick Sort** là bao nhiêu?"
                    onChange={(next) =>
                      updateQuestion(idx, (cur) => (cur.type === 'mcq' ? { ...cur, promptMd: next } : cur))
                    }
                  />

                  <div>
                    <Space style={{ width: '100%', justifyContent: 'space-between', marginBottom: 6 }}>
                      <Typography.Text strong>Các lựa chọn & chọn đáp án đúng</Typography.Text>
                      <Button
                        size="small"
                        icon={<Plus size={13} />}
                        disabled={question.options.length >= 6}
                        onClick={() =>
                          updateQuestion(idx, (cur) =>
                            cur.type === 'mcq' && cur.options.length < 6
                              ? { ...cur, options: [...cur.options, ''] }
                              : cur,
                          )
                        }
                      >
                        Thêm đáp án
                      </Button>
                    </Space>
                    <Radio.Group
                      style={{ width: '100%' }}
                      value={question.correctIndex}
                      onChange={(event) => {
                        const chosen = Number(event.target.value);
                        updateQuestion(idx, (cur) => (cur.type === 'mcq' ? { ...cur, correctIndex: chosen } : cur));
                      }}
                    >
                      <Space orientation="vertical" size={8} style={{ width: '100%' }}>
                        {question.options.map((opt, optIndex) => (
                          <Space key={`${question.id}-opt-${optIndex}`} style={{ width: '100%' }} align="center">
                            <Radio value={optIndex}>
                              <Typography.Text strong>{OPTION_LETTERS[optIndex] ?? optIndex + 1}</Typography.Text>
                            </Radio>
                            <Input
                              style={{ minWidth: 320, flex: 1 }}
                              value={opt}
                              placeholder={`Nội dung đáp án ${OPTION_LETTERS[optIndex] ?? optIndex + 1}`}
                              onChange={(event) => {
                                const text = event.target.value;
                                updateQuestion(idx, (cur) => {
                                  if (cur.type !== 'mcq') return cur;
                                  const nextOptions = [...cur.options];
                                  nextOptions[optIndex] = text;
                                  return { ...cur, options: nextOptions };
                                });
                              }}
                            />
                            <Button
                              size="small"
                              type="text"
                              danger
                              disabled={question.options.length <= 2}
                              icon={<Trash2 size={13} />}
                              onClick={() =>
                                updateQuestion(idx, (cur) => {
                                  if (cur.type !== 'mcq' || cur.options.length <= 2) return cur;
                                  const nextOptions = cur.options.filter((_, itemIdx) => itemIdx !== optIndex);
                                  const nextCorrect =
                                    cur.correctIndex === optIndex
                                      ? 0
                                      : cur.correctIndex > optIndex
                                        ? cur.correctIndex - 1
                                        : cur.correctIndex;
                                  return { ...cur, options: nextOptions, correctIndex: nextCorrect };
                                })
                              }
                            />
                          </Space>
                        ))}
                      </Space>
                    </Radio.Group>
                  </div>

                  <Space wrap style={{ width: '100%' }} size={16}>
                    <div>
                      <Typography.Text strong style={{ display: 'block', marginBottom: 4 }}>Điểm</Typography.Text>
                      <InputNumber
                        min={1}
                        max={100}
                        value={question.points}
                        onChange={(val) =>
                          updateQuestion(idx, (cur) =>
                            cur.type === 'mcq' ? { ...cur, points: typeof val === 'number' ? val : 1 } : cur,
                          )
                        }
                      />
                    </div>
                    <div style={{ flex: 1, minWidth: 260 }}>
                      <Typography.Text strong style={{ display: 'block', marginBottom: 4 }}>
                        Giải thích đáp án (hiện sau khi học sinh nộp bài)
                      </Typography.Text>
                      <Input
                        value={question.explanation}
                        maxLength={2000}
                        placeholder="Giải thích ngắn vì sao đáp án này đúng (tùy chọn)"
                        onChange={(event) =>
                          updateQuestion(idx, (cur) =>
                            cur.type === 'mcq' ? { ...cur, explanation: event.target.value } : cur,
                          )
                        }
                      />
                    </div>
                  </Space>
                </Space>
              ) : (
                <Space orientation="vertical" size={12} style={{ width: '100%' }}>
                  <Space wrap style={{ width: '100%' }} size={12}>
                    <div style={{ flex: 1, minWidth: 260 }}>
                      <Typography.Text strong style={{ display: 'block', marginBottom: 4 }}>Tiêu đề câu tự luận *</Typography.Text>
                      <Input
                        value={question.title}
                        maxLength={160}
                        placeholder="Ví dụ: Cài đặt Bubble Sort và đếm số lần hoán đổi"
                        onChange={(event) =>
                          updateQuestion(idx, (cur) =>
                            cur.type === 'essay' ? { ...cur, title: event.target.value } : cur,
                          )
                        }
                      />
                    </div>
                    <div>
                      <Typography.Text strong style={{ display: 'block', marginBottom: 4 }}>Điểm</Typography.Text>
                      <InputNumber
                        min={1}
                        max={100}
                        value={question.points}
                        onChange={(val) =>
                          updateQuestion(idx, (cur) =>
                            cur.type === 'essay' ? { ...cur, points: typeof val === 'number' ? val : 2 } : cur,
                          )
                        }
                      />
                    </div>
                  </Space>

                  <MarkdownFieldWithPreview
                    label="Đề bài tự luận / lập trình (hỗ trợ Markdown & xem trước) *"
                    value={question.promptMd}
                    rows={6}
                    placeholder={'### Yêu cầu\nCho dãy số nguyên `a` gồm `n` phần tử...\n\n**Ví dụ:**\n- Input: `5 1 4 2 8`\n- Output: `1 2 4 5 8`'}
                    onChange={(next) =>
                      updateQuestion(idx, (cur) => (cur.type === 'essay' ? { ...cur, promptMd: next } : cur))
                    }
                  />

                  <div>
                    <Typography.Text strong style={{ display: 'block', marginBottom: 6 }}>
                      Code gợi ý / Khung code Python khởi tạo trong IDE
                    </Typography.Text>
                    <Card size="small" styles={{ body: { padding: 0, overflow: 'hidden', borderRadius: 8 } }}>
                      <CodeEditor
                        language="python"
                        height={180}
                        theme={mode === 'dark' ? 'vs-dark' : 'light'}
                        value={question.starterCode}
                        onChange={(next) =>
                          updateQuestion(idx, (cur) =>
                            cur.type === 'essay' ? { ...cur, starterCode: next ?? '' } : cur,
                          )
                        }
                      />
                    </Card>
                  </div>
                </Space>
              )}
            </Card>
          ))}
        </Space>
      )}

      {initialSet && initialSet.questions.length === 0 && initialSet.problems.length > 0 && questions.length === 0 ? (
        <Alert
          type="info"
          showIcon
          title={`Đề này đang liên kết sẵn ${initialSet.problems.length} bài từ kho lớp. Bạn có thể lưu trực tiếp hoặc thêm câu hỏi mới vào đề.`}
        />
      ) : null}

      <Divider style={{ margin: '4px 0' }} />

      <Space style={{ width: '100%', justifyContent: 'flex-end' }}>
        <Button onClick={onCancel}>Hủy</Button>
        <Button type="primary" loading={busy} onClick={handleSave}>
          {initialSet ? 'Lưu thay đổi đề' : 'Tạo đề luyện tập'}
        </Button>
      </Space>
    </Space>
  );
}

/** Modal tạo mới hoặc cập nhật đề luyện tập toàn màn hình. */
export function PracticeSetEditorModal({
  open,
  classroomId,
  initialSet,
  busy,
  onCancel,
  onSubmit,
}: {
  open: boolean;
  classroomId: string;
  initialSet?: ClassroomPracticeSet | null | undefined;
  busy: boolean;
  onCancel: () => void;
  onSubmit: (input: ClassroomPracticeInput) => void;
}) {
  return (
    <Modal
      open={open}
      title={initialSet ? `Chỉnh sửa đề: ${initialSet.title}` : 'Tạo đề luyện tập mới'}
      footer={null}
      onCancel={onCancel}
      width="100vw"
      style={{ top: 0, maxWidth: '100vw', margin: 0, paddingBottom: 0 }}
      className={styles.fullscreenModal ?? ''}
      destroyOnHidden
    >
      {open ? (
        <PracticeSetEditorForm
          key={initialSet?.id ?? 'new-practice-set'}
          classroomId={classroomId}
          initialSet={initialSet}
          busy={busy}
          onCancel={onCancel}
          onSubmit={onSubmit}
        />
      ) : null}
    </Modal>
  );
}
