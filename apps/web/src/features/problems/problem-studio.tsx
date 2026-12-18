'use client';

import { ProblemTopicSelect } from './problem-topic-select';

import { useCallback, useEffect, useRef, useState } from 'react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Alert, App, Button, Card, Form, Input, InputNumber, Popconfirm, Result, Select, Skeleton, Space, Tabs, Tag, Upload } from 'antd';
import { Download, Plus, Upload as UploadIcon } from 'lucide-react';
import { problemDraftSchema, type Classroom, type ClassroomTopicOverview, type ProblemDetail, type ProblemDraft, type ProblemSummary, type UserSummary } from '@starter/shared';
import { PageHeader } from '@starter/ui';
import { apiRequest, ApiRequestError } from '../../services/api';
import { useMascotActions } from '../../providers/mascot-provider';
import { getSupabaseBrowser } from '../../lib/supabase/browser';
import { supabaseConfigured } from '../../lib/supabase/config';
import { parseAndValidateSolutionFile } from './solution-file';
import styles from './problem-studio.module.css';

const MarkdownView = dynamic(() => import('../../components/common/markdown-view').then((m) => m.MarkdownView), {
  loading: () => <Skeleton active paragraph={{ rows: 5 }} />,
});
const SolutionPreview = dynamic(() => import('../../components/common/solution-preview').then((m) => m.SolutionPreview), {
  ssr: false,
  loading: () => <Skeleton active paragraph={{ rows: 4 }} />,
});

const emptyDraft: ProblemDraft = {
  slug: '', title: '', contentMd: '', difficulty: 'easy', topic: '', tags: [], language: 'python',
  visibility: 'unlisted', classroomId: null, classroomIds: [], judgeMode: 'stdin', codeRules: [], starterCode: '', referenceCode: '', teacherSolution: null, tests: [],
};

/** Chỉ đọc các trường front matter đã cho phép; không diễn giải YAML hay thực thi mã. */
function parseMarkdownFile(source: string): { body: string; fields: Partial<ProblemDraft> } {
  const match = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(source);
  if (!match) return { body: source, fields: {} };
  const fields: Partial<ProblemDraft> = {};
  for (const line of match[1]!.split(/\r?\n/)) {
    if (!line.trim()) continue;
    const entry = /^([a-zA-Z]+):\s*(.*)$/.exec(line);
    if (!entry) throw new Error('Front matter chỉ hỗ trợ dạng tên: giá trị.');
    const [, key, raw] = entry;
    if (!['title', 'slug', 'difficulty', 'topic', 'tags', 'language', 'visibility'].includes(key!)) throw new Error(`Trường front matter không được hỗ trợ: ${key}`);
    let value: unknown = raw!.trim();
    if (raw!.trim().startsWith('"') || raw!.trim().startsWith('[')) {
      try { value = JSON.parse(raw!.trim()); } catch { throw new Error(`Giá trị front matter không hợp lệ: ${key}`); }
    }
    if (key === 'tags') {
      if (!Array.isArray(value) || !value.every((item) => typeof item === 'string')) throw new Error('Tags phải là mảng chuỗi JSON.');
      fields.tags = value;
    } else if (typeof value === 'string') {
      Object.assign(fields, { [key!]: value });
    } else throw new Error(`Giá trị front matter không hợp lệ: ${key}`);
  }
  return { body: source.slice(match[0].length), fields };
}

function draftFromDetail(detail: ProblemDetail): ProblemDraft {
  const classroomIds = detail.classroomIds?.length
    ? detail.classroomIds
    : detail.classroomId
      ? [detail.classroomId]
      : [];
  return {
    slug: detail.slug, title: detail.title, contentMd: detail.contentMd,
    difficulty: detail.difficulty, topic: detail.topic, tags: detail.tags,
    language: 'python', visibility: classroomIds.length > 0 ? 'classroom' : detail.visibility,
    classroomId: classroomIds[0] ?? null, classroomIds,
    classroomTopicIds: detail.classroomTopicIds ?? {},
    judgeMode: detail.judgeMode, codeRules: detail.codeRules ?? [], starterCode: detail.starterCode,
    referenceCode: detail.referenceCode ?? '', teacherSolution: detail.teacherSolution ?? null, tests: detail.tests,
  };
}

export function ProblemStudio({
  id,
  initialClassroomId,
  initialTopicId,
}: {
  id?: string;
  initialClassroomId?: string | undefined;
  initialTopicId?: string | undefined;
}) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const { message } = App.useApp();
  const { celebrate } = useMascotActions();
  const enabled = supabaseConfigured && Boolean(process.env.NEXT_PUBLIC_API_URL);
  const [draft, setDraft] = useState<ProblemDraft>(() => (
    !id && initialClassroomId
      ? {
          ...emptyDraft,
          visibility: 'classroom',
          classroomId: initialClassroomId,
          classroomIds: [initialClassroomId],
          ...(initialTopicId ? { classroomTopicIds: { [initialClassroomId]: initialTopicId } } : {}),
        }
      : emptyDraft
  ));
  const latestDraft = useRef(draft);
  const initialized = useRef(false);
  const [version, setVersion] = useState(1);
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [uploadingSolution, setUploadingSolution] = useState(false);
  const [localSolutionFile, setLocalSolutionFile] = useState<File | null>(null);
  const [tab, setTab] = useState('split');
  const principal = useQuery({ queryKey: ['me'], enabled, queryFn: () => apiRequest<UserSummary>('/auth/me') });
  const canTeach = principal.data?.data.roles.some((role) => role === 'teacher' || role === 'admin');
  const details = useQuery({ queryKey: ['problem', id], enabled: enabled && Boolean(id) && Boolean(canTeach), queryFn: () => apiRequest<ProblemDetail>(`/problems/${id}`) });
  const classrooms = useQuery({ queryKey: ['classrooms'], enabled: enabled && Boolean(canTeach), queryFn: () => apiRequest<Classroom[]>('/classrooms') });
  const primaryClassroomId = draft.classroomIds.length === 1 ? draft.classroomIds[0] : undefined;
  const primaryTopics = useQuery({
    queryKey: ['classroom-topics', primaryClassroomId],
    enabled: enabled && Boolean(canTeach) && Boolean(primaryClassroomId),
    queryFn: () => apiRequest<ClassroomTopicOverview>(`/classrooms/${primaryClassroomId}/topics`),
  });
  const status = details.data?.data.status;

  useEffect(() => {
    if (!id || !details.data || initialized.current) return;
    const value = draftFromDetail(details.data.data);
    setDraft(value); latestDraft.current = value;
    setVersion(details.data.data.currentVersion); initialized.current = true;
  }, [details.data, id]);

  useEffect(() => {
    if (!dirty) return;
    const onBeforeUnload = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ''; };
    const onNavigate = (event: MouseEvent) => {
      const target = event.target;
      const link = target instanceof Element ? target.closest('a[href]') : null;
      if (link instanceof HTMLAnchorElement && link.origin === window.location.origin && link.href !== window.location.href && !window.confirm('Bản nháp chưa được lưu. Rời trang?')) {
        event.preventDefault(); event.stopPropagation();
      }
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    document.addEventListener('click', onNavigate, true);
    return () => { window.removeEventListener('beforeunload', onBeforeUnload); document.removeEventListener('click', onNavigate, true); };
  }, [dirty]);

  function change(patch: Partial<ProblemDraft>) {
    setDraft((current) => { const next = { ...current, ...patch }; latestDraft.current = next; return next; });
    setDirty(true);
  }

  const save = useCallback(async (): Promise<{ id: string; version: number } | null> => {
    if (busy) return null;
    const selectedClassTopicName = primaryClassroomId
      ? primaryTopics.data?.data.topics.find((t) => t.id === draft.classroomTopicIds?.[primaryClassroomId])?.name
      : undefined;
    const candidateDraft = !draft.topic.trim() && selectedClassTopicName
      ? { ...draft, topic: selectedClassTopicName }
      : draft;
    const parsed = problemDraftSchema.safeParse(candidateDraft);
    if (!parsed.success) { void message.error(parsed.error.issues[0]?.message ?? 'Thông tin bài chưa hợp lệ.'); return null; }
    setBusy(true);
    const snapshot = JSON.stringify(parsed.data);
    try {
      const response = id
        ? await apiRequest<ProblemSummary>(`/problems/${id}`, { method: 'PUT', body: JSON.stringify({ expectedVersion: version, draft: parsed.data }) })
        : await apiRequest<ProblemSummary>('/problems', { method: 'POST', body: snapshot });
      setVersion(response.data.currentVersion);
      if (JSON.stringify(latestDraft.current) === snapshot) setDirty(false);
      void queryClient.invalidateQueries({ queryKey: ['problem-topics'] });
      if (!id) router.replace(`/teacher/problems/${response.data.id}`);
      void message.success('Đã lưu bản nháp');
      if (!dirty) celebrate('Đã lưu bản nháp bài tập!');
      return { id: response.data.id, version: response.data.currentVersion };
    } catch (error) {
      void message.error(error instanceof ApiRequestError && error.status === 409 ? 'Bài đã được sửa ở nơi khác. Tải lại trước khi ghi tiếp.' : error instanceof Error ? error.message : 'Không lưu được bài.');
      return null;
    } finally { setBusy(false); }
  }, [busy, celebrate, dirty, draft, id, message, primaryClassroomId, primaryTopics.data, queryClient, router, version]);

  useEffect(() => {
    if (!id || !initialized.current || !dirty || busy || !problemDraftSchema.safeParse(draft).success) return;
    const timer = window.setTimeout(() => { void save(); }, 3000);
    return () => window.clearTimeout(timer);
  }, [busy, dirty, draft, id, save]);

  async function publish() {
    const saved = dirty ? await save() : id ? { id, version } : await save();
    if (!saved) return;
    setBusy(true);
    try {
      await apiRequest(`/problems/${saved.id}/publish`, { method: 'POST', body: JSON.stringify({ expectedVersion: saved.version }) });
      await details.refetch();
      void message.success('Đã xuất bản bài tập');
      celebrate('Xuất bản bài tập thành công!');
    } catch (error) { void message.error(error instanceof Error ? error.message : 'Không xuất bản được bài.'); }
    finally { setBusy(false); }
  }

  async function archive() {
    if (!id) return;
    setBusy(true);
    try { await apiRequest(`/problems/${id}/archive`, { method: 'POST' }); router.push('/teacher/problems'); void message.success('Đã lưu trữ bài'); }
    catch (error) { void message.error(error instanceof Error ? error.message : 'Không lưu trữ được bài.'); }
    finally { setBusy(false); }
  }

  function exportMarkdown() {
    const metadata = [
      `title: ${JSON.stringify(draft.title)}`, `slug: ${JSON.stringify(draft.slug)}`,
      `difficulty: ${JSON.stringify(draft.difficulty)}`, `topic: ${JSON.stringify(draft.topic)}`,
      `tags: ${JSON.stringify(draft.tags)}`, `language: ${JSON.stringify(draft.language)}`,
      `visibility: ${JSON.stringify(draft.visibility)}`,
    ];
    const blob = new Blob([`---\n${metadata.join('\n')}\n---\n${draft.contentMd}`], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a'); link.href = url; link.download = `${draft.slug || 'bai-tap'}.md`; link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  /** Nạp file đáp án (.md đọc trực tiếp để preview; .pdf/.docx/.doc đẩy lên kho riêng tư qua signed URL). */
  async function uploadTeacherSolution(file: File) {
    setUploadingSolution(true);
    try {
      const parsed = await parseAndValidateSolutionFile(file);
      if (parsed.format === 'markdown') {
        setLocalSolutionFile(null);
        change({ teacherSolution: parsed });
        void message.success(`Đã nhập file đáp án ${file.name}.`);
        celebrate(`Đã nạp đáp án ${file.name}!`);
        return Upload.LIST_IGNORE;
      }
      const { data: uploadTarget } = await apiRequest<{ bucket: string; path: string; token: string }>('/storage/upload-url', {
        method: 'POST',
        body: JSON.stringify({ fileName: file.name }),
      });
      const { error: uploadError } = await getSupabaseBrowser()
        .storage
        .from(uploadTarget.bucket)
        .uploadToSignedUrl(uploadTarget.path, uploadTarget.token, file, { contentType: parsed.mimeType });
      if (uploadError) throw new Error(uploadError.message || 'Không tải được tệp đáp án lên kho lưu trữ.');
      setLocalSolutionFile(file);
      change({
        teacherSolution: {
          format: parsed.format,
          fileName: parsed.fileName,
          mimeType: parsed.mimeType,
          sizeBytes: parsed.sizeBytes,
          storagePath: uploadTarget.path,
        },
      });
      void message.success(`Đã tải lên file đáp án ${file.name}.`);
      celebrate(`Đã tải lên đáp án ${file.name}!`);
    } catch (error) {
      void message.error(error instanceof Error ? error.message : 'Không xử lý được tệp đáp án.');
    } finally {
      setUploadingSolution(false);
    }
    return Upload.LIST_IGNORE;
  }

  if (!enabled) return <Alert type="warning" showIcon title="Cần cấu hình đăng nhập và API để soạn bài." />;
  if (principal.isLoading) return <Card loading />;
  if (principal.error) return <Alert type="error" showIcon title="Không kiểm tra được quyền giáo viên" description={principal.error.message} action={<Button onClick={() => void principal.refetch()}>Thử lại</Button>} />;
  if (!canTeach) return <Result status="403" title="Chỉ giáo viên được soạn bài" extra={<Link href="/problems">Về kho bài tập</Link>} />;

  return <Space orientation="vertical" size="large" style={{ width: '100%' }}>
    <Link href={initialClassroomId ? `/teacher/problems?classroomId=${encodeURIComponent(initialClassroomId)}` : '/teacher/problems'}>
      ← Quản lý bài tập
    </Link>
    <PageHeader title={id ? 'Markdown Studio' : 'Tạo bài tập'} description={id ? `Phiên bản ${version} · ${status === 'published' ? 'Đã xuất bản' : status === 'archived' ? 'Đã lưu trữ' : 'Bản nháp'} · ${busy ? 'Đang lưu' : dirty ? 'Chưa đồng bộ' : 'Đã lưu'}` : 'Soạn đề, ví dụ và test case cho bài Python.'} extra={<Space wrap>
      <Button icon={<Download size={16} />} onClick={exportMarkdown}>Xuất Markdown</Button>
      <Button onClick={() => void save()} loading={busy} disabled={!dirty && Boolean(id)}>Lưu nháp</Button>
      <Button type="primary" onClick={() => void publish()} loading={busy} disabled={status === 'archived'}>Xuất bản</Button>
      {id && status !== 'archived' && <Popconfirm title="Lưu trữ bài này?" onConfirm={() => void archive()}><Button danger>Lưu trữ</Button></Popconfirm>}
    </Space>} />
    {!enabled && <Alert type="warning" showIcon title="Cần cấu hình đăng nhập và API để lưu bài." />}
    {details.error && <Alert type="error" showIcon title="Không tải được bài" description={details.error.message} action={<Button onClick={() => void details.refetch()}>Thử lại</Button>} />}
    {status === 'published' && <Alert type="info" showIcon title="Nội dung đang công bố vẫn giữ nguyên cho đến khi bạn xuất bản bản chỉnh sửa." />}
    <div className={styles.layout}>
      <Card title="Thông tin bài tập" loading={Boolean(id) && details.isLoading}>
        <Form layout="vertical">
          <Form.Item label="Tiêu đề" required><Input value={draft.title} maxLength={160} onChange={(event) => change({ title: event.target.value })} /></Form.Item>
          <Form.Item label="Mã đường dẫn" required><Input value={draft.slug} maxLength={100} onChange={(event) => change({ slug: event.target.value.toLowerCase().replace(/[^a-z0-9-]/g, '-') })} /></Form.Item>
          <div className={styles.twoColumns}>
            <Form.Item label="Độ khó"><Select value={draft.difficulty} onChange={(value) => change({ difficulty: value })} options={[{ value: 'easy', label: 'Dễ' }, { value: 'medium', label: 'Trung bình' }, { value: 'hard', label: 'Nâng cao' }]} /></Form.Item>
            <Form.Item label="Chủ đề" required>
              <ProblemTopicSelect
                value={draft.topic}
                onChange={(nextTopic) => change({ topic: nextTopic })}
                allowCreate
                allowClear={false}
                placeholder="Chọn hoặc thêm chủ đề"
                ariaLabel="Chủ đề"
              />
            </Form.Item>
          </div>
          <Form.Item label="Thẻ"><Select mode="tags" value={draft.tags} maxTagCount="responsive" onChange={(value) => change({ tags: value })} tokenSeparators={[',']} /></Form.Item>
          <div className={styles.twoColumns}>
            <Form.Item label="Cách chấm"><Select value={draft.judgeMode} onChange={(value) => change({ judgeMode: value })} options={[{ value: 'stdin', label: 'stdin / stdout' }, { value: 'function', label: 'Gọi hàm' }]} /></Form.Item>
            <Form.Item label="Quy tắc AST khi nộp bài" extra="Kiểm tra ràng buộc cú pháp khi học sinh bấm Nộp bài (không chặn Chạy thử).">
              <Select
                mode="multiple"
                allowClear
                placeholder="Không bắt buộc"
                value={draft.codeRules}
                onChange={(values) => change({ codeRules: values })}
                options={[
                  { value: 'no_sort', label: 'Cấm sorted() / .sort()' },
                  { value: 'no_break', label: 'Cấm dùng break' },
                  { value: 'no_index', label: 'Cấm dùng .index()' },
                  { value: 'require_def', label: 'Bắt buộc có hàm def' },
                ]}
              />
            </Form.Item>
          </div>
          <Form.Item label="Các lớp được xem bài tập" extra="Chỉ học sinh trong các lớp được chọn (sau khi xuất bản) mới nhìn thấy bài này.">
            <Select
              mode="multiple"
              allowClear
              placeholder="Chọn một hoặc nhiều lớp (để trống nếu chưa giao lớp nào)"
              value={draft.classroomIds}
              loading={classrooms.isLoading}
              onChange={(values: string[]) => change({
                visibility: values.length > 0 ? 'classroom' : 'unlisted',
                classroomId: values[0] ?? null,
                classroomIds: values,
              })}
              options={classrooms.data?.data.filter((item) => item.memberStatus === 'owner' && item.status === 'active').map((item) => ({ value: item.id, label: item.name })) ?? []}
            />
          </Form.Item>
          {primaryClassroomId && (
            <Form.Item label="Chủ đề trong lớp đang chọn" extra="Có thể phân loại hoặc thay đổi chủ đề ngay trong trang Quản lý bài tập theo lớp.">
              <Select
                allowClear
                placeholder="Chưa phân chủ đề"
                loading={primaryTopics.isLoading}
                value={draft.classroomTopicIds?.[primaryClassroomId] ?? undefined}
                onChange={(topicId: string | undefined) => change({
                  classroomTopicIds: {
                    ...(draft.classroomTopicIds ?? {}),
                    [primaryClassroomId]: topicId ?? null,
                  },
                })}
                options={(primaryTopics.data?.data.topics ?? []).map((item) => ({ value: item.id, label: item.name }))}
              />
            </Form.Item>
          )}
        </Form>
      </Card>
      <Card title="Nội dung Markdown" loading={Boolean(id) && details.isLoading} extra={<Upload accept=".md,.markdown,text/markdown" showUploadList={false} beforeUpload={async (file) => {
        if (!/\.(md|markdown)$/i.test(file.name) || file.size > 1024 * 1024) { void message.error('Chỉ nhận .md/.markdown tối đa 1 MB.'); return Upload.LIST_IGNORE; }
        try {
          const text = new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer());
          const imported = parseMarkdownFile(text);
          change({ ...imported.fields, contentMd: imported.body });
          void message.success(`Đã nhập ${file.name} (${Math.ceil(file.size / 1024)} KB)`);
        } catch (error) { void message.error(error instanceof Error ? error.message : 'File Markdown không hợp lệ.'); }
        return Upload.LIST_IGNORE;
      }}><Button icon={<UploadIcon size={16} />}>Nhập .md</Button></Upload>}>
        <Tabs activeKey={tab} onChange={setTab} items={[
          { key: 'source', label: 'Mã nguồn' }, { key: 'preview', label: 'Xem trước' }, { key: 'split', label: 'Song song' },
        ]} />
        <div className={tab === 'split' ? styles.split : styles.single}>
          {tab !== 'preview' && <Input.TextArea aria-label="Nội dung Markdown" value={draft.contentMd} onChange={(event) => change({ contentMd: event.target.value })} className={styles.editor ?? ''} placeholder={'# Tiêu đề bài tập\n\nMô tả yêu cầu, ví dụ và ràng buộc...'} spellCheck={false} />}
          {tab !== 'source' && <div className={styles.preview}><MarkdownView source={draft.contentMd} /></div>}
        </div>
      </Card>
    </div>
    <div className={styles.layout}>
      <Card title="Cấu hình Python">
        <Form layout="vertical">
          <Form.Item label="Mã khởi đầu"><Input.TextArea value={draft.starterCode} onChange={(event) => change({ starterCode: event.target.value })} rows={7} className={styles.codeInput ?? ''} /></Form.Item>
          <Form.Item label="Đáp án mẫu (chỉ giáo viên thấy)" required><Input.TextArea value={draft.referenceCode} onChange={(event) => change({ referenceCode: event.target.value })} rows={7} className={styles.codeInput ?? ''} /></Form.Item>
          <Form.Item label="Tài liệu đáp án cho giáo viên (.md, .pdf, Word)" extra="Chỉ giáo viên sở hữu bài và quản trị viên xem được; học sinh không nhận được tài liệu này.">
            <Space orientation="vertical" style={{ width: '100%' }}>
              <Upload accept=".md,.markdown,.pdf,.doc,.docx" showUploadList={false} disabled={uploadingSolution} beforeUpload={uploadTeacherSolution}>
                <Button icon={<UploadIcon size={16} />} loading={uploadingSolution}>
                  {draft.teacherSolution ? 'Thay đổi file đáp án' : 'Tải lên file đáp án (.md, .pdf, .docx, .doc)'}
                </Button>
              </Upload>
              {draft.teacherSolution && (
                <SolutionPreview
                  solution={draft.teacherSolution}
                  problemId={id}
                  localFile={localSolutionFile}
                  onRemove={() => { setLocalSolutionFile(null); change({ teacherSolution: null }); }}
                />
              )}
            </Space>
          </Form.Item>
        </Form>
      </Card>
      <Card title="Test case" extra={<Button icon={<Plus size={16} />} onClick={() => change({ tests: [...draft.tests, { visibility: 'sample', input: '', expected: '', weight: 1 }] })}>Thêm test</Button>}>
        {draft.tests.length === 0 && <Alert type="info" showIcon title="Cần ít nhất một test mẫu và một test ẩn trước khi xuất bản." />}
        {draft.tests.map((test, index) => <div className={styles.testCase} key={index}>
          <Space style={{ justifyContent: 'space-between', width: '100%' }}><Tag>{test.visibility === 'sample' ? 'Test mẫu' : 'Test ẩn'}</Tag><Button size="small" danger onClick={() => change({ tests: draft.tests.filter((_, position) => position !== index) })}>Xóa</Button></Space>
          <div className={styles.twoColumns}>
            <Form.Item label="Loại"><Select value={test.visibility} onChange={(value) => change({ tests: draft.tests.map((item, position) => position === index ? { ...item, visibility: value } : item) })} options={[{ value: 'sample', label: 'Công khai' }, { value: 'hidden', label: 'Ẩn' }]} /></Form.Item>
            <Form.Item label="Trọng số"><InputNumber min={1} max={100} value={test.weight} onChange={(value) => change({ tests: draft.tests.map((item, position) => position === index ? { ...item, weight: value ?? 1 } : item) })} style={{ width: '100%' }} /></Form.Item>
          </div>
          <Form.Item label="Input"><Input.TextArea value={test.input} onChange={(event) => change({ tests: draft.tests.map((item, position) => position === index ? { ...item, input: event.target.value } : item) })} rows={2} className={styles.codeInput ?? ''} /></Form.Item>
          <Form.Item label="Expected output" required><Input.TextArea value={test.expected} onChange={(event) => change({ tests: draft.tests.map((item, position) => position === index ? { ...item, expected: event.target.value } : item) })} rows={2} className={styles.codeInput ?? ''} /></Form.Item>
        </div>)}
      </Card>
    </div>
    <Alert type="warning" showIcon title="Chưa có dịch vụ chấm Python" description="Bài có thể được soạn và xuất bản, nhưng chạy thử và nộp bài chỉ hoạt động sau khi triển khai judge an toàn." />
  </Space>;
}
