'use client';

import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Alert, App, Button, Card, Empty, Form, Input, Modal, Popconfirm, Select, Skeleton, Space, Table, Tabs, Tag, Typography, Upload } from 'antd';
import { Pencil, Play, Plus, RotateCw, Save, Trash2, Upload as UploadIcon } from 'lucide-react';
import {
  algorithmInputSchema,
  type AlgorithmDetail,
  type AlgorithmInput,
  type AlgorithmSummary,
  type UserSummary,
} from '@starter/shared';
import { PageHeader } from '@starter/ui';
import { apiRequest } from '../../services/api';
import { useMascotActions } from '../../providers/mascot-provider';
import { supabaseConfigured } from '../../lib/supabase/config';
import { validationMessage } from '../../lib/validation-message';
import { buildPreviewDocument, readAlgorithmHtmlFile } from './algorithm-html';
import styles from './algorithm-visualizer.module.css';

type ImportedAlgorithm = { fileName: string; html: string };

const emptyEditorValues: AlgorithmInput = {
  title: '',
  topic: '',
  description: '',
  fileName: '',
  htmlContent: '',
};

/** Biểu mẫu thêm/sửa thuật toán: chỉ khởi tạo `useForm` khi `<Form>` đang được mount trong Modal. */
function AlgorithmEditorForm({
  initialValues,
  busy,
  onCancel,
  onSubmit,
  onUploadMessage,
}: {
  initialValues: AlgorithmInput;
  busy: boolean;
  onCancel: () => void;
  onSubmit: (values: AlgorithmInput) => void;
  onUploadMessage: (kind: 'success' | 'error', text: string) => void;
}) {
  const [form] = Form.useForm<AlgorithmInput>();

  async function handleHtmlUpload(file: File) {
    try {
      const { fileName, htmlContent } = await readAlgorithmHtmlFile(file);
      const currentTitle = String(form.getFieldValue('title') ?? '').trim();
      form.setFieldsValue({
        ...(currentTitle ? {} : { title: fileName.replace(/\.html?$/i, '') }),
        fileName,
        htmlContent,
      });
      onUploadMessage('success', `Đã nạp ${fileName}.`);
    } catch (error) {
      onUploadMessage('error', error instanceof Error ? error.message : 'Không đọc được file HTML.');
    }
    return Upload.LIST_IGNORE;
  }

  function handleFinish(values: AlgorithmInput) {
    const parsed = algorithmInputSchema.safeParse(values);
    if (!parsed.success) {
      form.setFields(parsed.error.issues.map((issue) => ({
        name: issue.path[0] as keyof AlgorithmInput,
        errors: [validationMessage(issue)],
      })));
      return;
    }
    onSubmit(parsed.data);
  }

  return (
    <Form form={form} layout="vertical" initialValues={initialValues} onFinish={(values) => handleFinish(values as AlgorithmInput)}>
      <Form.Item name="title" label="Tên thuật toán" rules={[{ required: true, min: 2, max: 160 }]}>
        <Input maxLength={160} placeholder="Ví dụ: Bubble Sort" />
      </Form.Item>
      <Form.Item name="topic" label="Chủ đề">
        <Input maxLength={80} placeholder="Ví dụ: Sắp xếp, Tìm kiếm, Đồ thị" />
      </Form.Item>
      <Form.Item name="description" label="Mô tả ngắn">
        <Input.TextArea rows={2} maxLength={1000} placeholder="Giải thích ngắn gọn thuật toán hoặc cách tương tác..." />
      </Form.Item>
      <Form.Item label="File mô phỏng HTML (.html / .htm)" required>
        <Upload accept=".html,.htm,text/html" showUploadList={false} beforeUpload={handleHtmlUpload}>
          <Button icon={<UploadIcon size={16} />}>Tải lên file HTML</Button>
        </Upload>
      </Form.Item>
      <Form.Item name="fileName" label="Tên tệp" rules={[{ required: true, max: 160 }]}>
        <Input readOnly placeholder="Chưa chọn file .html" />
      </Form.Item>
      <Form.Item name="htmlContent" label="Mã HTML mô phỏng" rules={[{ required: true }]}>
        <Input.TextArea rows={6} spellCheck={false} placeholder="Nội dung HTML sẽ tự điền sau khi tải file lên..." />
      </Form.Item>
      <Space style={{ justifyContent: 'flex-end', width: '100%' }}>
        <Button onClick={onCancel}>Hủy</Button>
        <Button type="primary" htmlType="submit" loading={busy}>Lưu thuật toán</Button>
      </Space>
    </Form>
  );
}

/** Trang Mô tả thuật toán: tìm kiếm & chạy mô phỏng HTML cho mọi người dùng, CRUD thư viện chỉ dành cho admin. */
export function AlgorithmVisualizer() {
  const { message } = App.useApp();
  const { celebrate } = useMascotActions();
  const queryClient = useQueryClient();
  const enabled = supabaseConfigured && Boolean(process.env.NEXT_PUBLIC_API_URL);

  const [activeTab, setActiveTab] = useState<'library' | 'sandbox'>('library');
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [topic, setTopic] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [runNonce, setRunNonce] = useState(0);

  useEffect(() => {
    const timer = window.setTimeout(() => setSearch(searchInput), 250);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  // Trạng thái xem thử file HTML cục bộ của người dùng
  const [localName, setLocalName] = useState('');
  const [imported, setImported] = useState<ImportedAlgorithm | null>(null);
  const [importing, setImporting] = useState(false);

  // Trạng thái hộp thoại thêm/sửa thuật toán (chỉ admin)
  const [editorMode, setEditorMode] = useState<'new' | string | null>(null);
  const [editorInitial, setEditorInitial] = useState<AlgorithmInput | null>(null);
  const [modalLoading, setModalLoading] = useState(false);

  const principal = useQuery({
    queryKey: ['me'],
    enabled,
    queryFn: () => apiRequest<UserSummary>('/auth/me'),
  });
  const isAdmin = Boolean(principal.data?.data.roles.includes('admin'));

  const algorithms = useQuery({
    queryKey: ['algorithms', search, topic],
    enabled,
    queryFn: () => {
      const params = new URLSearchParams();
      if (search.trim()) params.set('search', search.trim());
      if (topic.trim()) params.set('topic', topic.trim());
      const qs = params.toString();
      return apiRequest<AlgorithmSummary[]>(`/algorithms${qs ? `?${qs}` : ''}`);
    },
  });

  const items = useMemo(() => algorithms.data?.data ?? [], [algorithms.data]);
  const effectiveSelectedId = selectedId && items.some((item) => item.id === selectedId)
    ? selectedId
    : items[0]?.id ?? null;

  const selectedDetail = useQuery({
    queryKey: ['algorithm', effectiveSelectedId],
    enabled: enabled && Boolean(effectiveSelectedId),
    queryFn: () => apiRequest<AlgorithmDetail>(`/algorithms/${effectiveSelectedId}`),
  });

  const topics = useMemo(() => {
    const set = new Set<string>();
    for (const item of items) {
      if (item.topic.trim()) set.add(item.topic.trim());
    }
    if (topic.trim()) set.add(topic.trim());
    return [...set].sort((a, b) => a.localeCompare(b, 'vi'));
  }, [items, topic]);

  const selectedHtml = selectedDetail.data?.data.htmlContent;
  const libraryPreview = useMemo(
    () => (selectedHtml ? buildPreviewDocument(selectedHtml) : undefined),
    [selectedHtml],
  );

  const localPreview = useMemo(
    () => (imported ? buildPreviewDocument(imported.html) : undefined),
    [imported],
  );
  const localTitle = localName.trim() || 'Thuật toán chưa đặt tên';

  const saveMutation = useMutation({
    mutationFn: ({ id, input }: { id?: string; input: AlgorithmInput }) =>
      apiRequest<AlgorithmDetail>(id ? `/algorithms/${id}` : '/algorithms', {
        method: id ? 'PUT' : 'POST',
        body: JSON.stringify(input),
      }),
    onSuccess: async ({ data }) => {
      setEditorMode(null);
      setEditorInitial(null);
      setSelectedId(data.id);
      setActiveTab('library');
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['algorithms'] }),
        queryClient.invalidateQueries({ queryKey: ['algorithm', data.id] }),
      ]);
      void message.success('Đã lưu mô phỏng thuật toán.');
      celebrate('Đã lưu mô phỏng thuật toán mới!');
    },
    onError: (error) => void message.error(error.message),
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => apiRequest<void>(`/algorithms/${id}`, { method: 'DELETE' }),
    onSuccess: async (_data, deletedId) => {
      if (selectedId === deletedId) setSelectedId(null);
      await queryClient.invalidateQueries({ queryKey: ['algorithms'] });
      void message.success('Đã xóa thuật toán.');
    },
    onError: (error) => void message.error(error.message),
  });

  function openCreate(prefill?: Partial<AlgorithmInput>) {
    setEditorInitial({ ...emptyEditorValues, ...prefill });
    setEditorMode('new');
  }

  async function openEdit(id: string) {
    setEditorInitial(null);
    setEditorMode(id);
    setModalLoading(true);
    try {
      const { data } = await apiRequest<AlgorithmDetail>(`/algorithms/${id}`);
      setEditorInitial({
        title: data.title,
        topic: data.topic,
        description: data.description,
        fileName: data.fileName,
        htmlContent: data.htmlContent,
      });
    } catch (error) {
      setEditorMode(null);
      void message.error(error instanceof Error ? error.message : 'Không tải được thuật toán để sửa.');
    } finally {
      setModalLoading(false);
    }
  }

  async function handleLocalImport(file: File) {
    setImporting(true);
    try {
      const { fileName, htmlContent } = await readAlgorithmHtmlFile(file);
      setImported({ fileName, html: htmlContent });
      setLocalName((current) => current.trim() || fileName.replace(/\.html?$/i, ''));
      void message.success(`Đã nhập ${fileName}.`);
      celebrate('Mô phỏng đang chạy rồi kìa!');
    } catch (error) {
      void message.error(error instanceof Error ? error.message : 'Không đọc được file HTML UTF-8.');
    } finally {
      setImporting(false);
    }
    return Upload.LIST_IGNORE;
  }

  const selectedSummary = items.find((item) => item.id === effectiveSelectedId);

  return (
    <div className={styles.page}>
      <PageHeader
        title="Mô tả thuật toán"
        description="Tìm kiếm và xem hình chạy mô phỏng thuật toán, hoặc tự upload file HTML để chạy thử."
        extra={isAdmin ? (
          <Button type="primary" icon={<Plus size={16} />} onClick={() => openCreate()}>
            Thêm thuật toán
          </Button>
        ) : undefined}
      />

      <Tabs
        activeKey={activeTab}
        onChange={(key) => setActiveTab(key as 'library' | 'sandbox')}
        items={[
          {
            key: 'library',
            label: 'Thư viện thuật toán',
            children: (
              <Space orientation="vertical" size="large" style={{ width: '100%' }}>
                {!enabled && (
                  <Alert
                    type="warning"
                    showIcon
                    title="Cần cấu hình đăng nhập và API để xem thư viện thuật toán."
                  />
                )}
                {algorithms.error && (
                  <Alert
                    type="error"
                    showIcon
                    title="Không tải được danh sách thuật toán"
                    description={algorithms.error.message}
                    action={<Button icon={<RotateCw size={16} />} onClick={() => void algorithms.refetch()}>Thử lại</Button>}
                  />
                )}

                <Card>
                  <div className={styles.toolbar}>
                    <Input.Search
                      className={styles.searchInput ?? ''}
                      placeholder="Tìm thuật toán theo tên, chủ đề hoặc mô tả..."
                      aria-label="Tìm kiếm thuật toán"
                      allowClear
                      value={searchInput}
                      onChange={(event) => setSearchInput(event.target.value)}
                      onSearch={(value) => { setSearchInput(value); setSearch(value); }}
                    />
                    <Select
                      className={styles.topicSelect ?? ''}
                      allowClear
                      placeholder="Tất cả chủ đề"
                      aria-label="Lọc theo chủ đề"
                      value={topic || undefined}
                      onChange={(value) => setTopic(value ?? '')}
                      options={topics.map((item) => ({ value: item, label: item }))}
                    />
                  </div>

                  {algorithms.isLoading ? (
                    <Skeleton active paragraph={{ rows: 3 }} />
                  ) : items.length === 0 ? (
                    <Empty
                      description={
                        search || topic
                          ? 'Không tìm thấy thuật toán phù hợp.'
                          : isAdmin
                            ? 'Chưa có thuật toán nào. Hãy bấm "Thêm thuật toán" để tải file HTML lên.'
                            : 'Chưa có thuật toán trong thư viện. Bạn có thể chuyển sang tab "Upload file HTML xem thử".'
                      }
                    />
                  ) : (
                    <Table<AlgorithmSummary>
                      rowKey="id"
                      size="small"
                      dataSource={items}
                      pagination={false}
                      scroll={{ x: 780 }}
                      rowClassName={(item) =>
                        item.id === effectiveSelectedId ? (styles.tableRowActive ?? '') : (styles.tableRow ?? '')
                      }
                      onRow={(item) => ({
                        onClick: () => {
                          setSelectedId(item.id);
                          setRunNonce((n) => n + 1);
                        },
                      })}
                      columns={[
                        {
                          title: '#',
                          width: 48,
                          align: 'center',
                          render: (_value, _item, index) => index + 1,
                        },
                        {
                          title: 'Thuật toán',
                          dataIndex: 'title',
                          width: 260,
                          ellipsis: true,
                          render: (title: string, item) => (
                            <Typography.Text strong={item.id === effectiveSelectedId}>{title}</Typography.Text>
                          ),
                        },
                        {
                          title: 'Chủ đề',
                          dataIndex: 'topic',
                          width: 115,
                          render: (val: string) => (val ? <Tag color="blue">{val}</Tag> : <Typography.Text type="secondary">—</Typography.Text>),
                        },
                        {
                          title: 'Mô tả',
                          dataIndex: 'description',
                          ellipsis: true,
                          render: (val: string) => (
                            <Typography.Text type="secondary">{val || '—'}</Typography.Text>
                          ),
                        },
                        {
                          title: 'Tệp',
                          dataIndex: 'fileName',
                          width: 160,
                          ellipsis: true,
                          render: (val: string) => (
                            <Typography.Text type="secondary" style={{ fontSize: 12 }}>{val}</Typography.Text>
                          ),
                        },
                        {
                          title: 'Thao tác',
                          width: isAdmin ? 215 : 95,
                          align: 'right',
                          render: (_value, item) => {
                            const active = item.id === effectiveSelectedId;
                            return (
                              <Space size={4} onClick={(event) => event.stopPropagation()}>
                                <Button
                                  size="small"
                                  type={active ? 'primary' : 'default'}
                                  icon={<Play size={13} />}
                                  aria-label={`Chạy ${item.title}`}
                                  onClick={() => {
                                    setSelectedId(item.id);
                                    setRunNonce((n) => n + 1);
                                  }}
                                >
                                  Xem
                                </Button>
                                {isAdmin ? (
                                  <>
                                    <Button
                                      size="small"
                                      icon={<Pencil size={13} />}
                                      aria-label={`Sửa ${item.title}`}
                                      onClick={() => void openEdit(item.id)}
                                    >
                                      Sửa
                                    </Button>
                                    <Popconfirm
                                      title={`Xóa thuật toán "${item.title}"?`}
                                      onConfirm={() => deleteMutation.mutate(item.id)}
                                    >
                                      <Button
                                        size="small"
                                        danger
                                        icon={<Trash2 size={13} />}
                                        loading={deleteMutation.isPending}
                                        aria-label={`Xóa ${item.title}`}
                                      />
                                    </Popconfirm>
                                  </>
                                ) : null}
                              </Space>
                            );
                          },
                        },
                      ]}
                    />
                  )}
                </Card>

                <Card
                  title={selectedSummary ? `Mô phỏng: ${selectedSummary.title}` : 'Khung chạy mô phỏng'}
                  extra={selectedSummary ? (
                    <Space wrap>
                      {selectedSummary.topic && <Tag color="blue">{selectedSummary.topic}</Tag>}
                      <Button
                        size="small"
                        icon={<Play size={14} />}
                        onClick={() => setRunNonce((n) => n + 1)}
                      >
                        Chạy lại
                      </Button>
                    </Space>
                  ) : undefined}
                >
                  {selectedDetail.error ? (
                    <Alert
                      type="error"
                      showIcon
                      title="Không tải được mô phỏng"
                      description={selectedDetail.error.message}
                    />
                  ) : selectedDetail.isLoading ? (
                    <Skeleton active paragraph={{ rows: 8 }} />
                  ) : libraryPreview && selectedSummary ? (
                    <Space orientation="vertical" size="middle" style={{ width: '100%' }}>
                      {selectedSummary.description && (
                        <Typography.Paragraph type="secondary" style={{ marginBottom: 0 }}>
                          {selectedSummary.description}
                        </Typography.Paragraph>
                      )}
                      <iframe
                        key={`${selectedSummary.id}-${runNonce}`}
                        className={styles.preview}
                        loading="lazy"
                        title={`Mô phỏng ${selectedSummary.title}`}
                        srcDoc={libraryPreview}
                        sandbox="allow-scripts"
                        referrerPolicy="no-referrer"
                      />
                    </Space>
                  ) : (
                    <Empty description="Chọn một thuật toán ở trên để xem mô phỏng chạy trực quan." />
                  )}
                </Card>
              </Space>
            ),
          },
          {
            key: 'sandbox',
            label: 'Upload file HTML xem thử',
            children: (
              <Space orientation="vertical" size="large" style={{ width: '100%' }}>
                <Card>
                  <div className={styles.form}>
                    <label htmlFor="algorithm-name"><Typography.Text strong>Tên thuật toán</Typography.Text></label>
                    <Input
                      id="algorithm-name"
                      value={localName}
                      maxLength={100}
                      onChange={(event) => setLocalName(event.target.value)}
                      placeholder="Ví dụ: Bubble Sort"
                    />
                    <Space wrap>
                      <Upload accept=".html,.htm,text/html" showUploadList={false} beforeUpload={handleLocalImport}>
                        <Button type="primary" icon={<UploadIcon size={16} />} loading={importing}>Nhập file HTML</Button>
                      </Upload>
                      {imported && isAdmin && (
                        <Button
                          icon={<Save size={16} />}
                          onClick={() => openCreate({ title: localTitle, fileName: imported.fileName, htmlContent: imported.html })}
                        >
                          Lưu vào thư viện
                        </Button>
                      )}
                      {imported && (
                        <Button onClick={() => { setImported(null); setLocalName(''); }}>Xóa bản xem trước</Button>
                      )}
                    </Space>
                  </div>
                  <Alert
                    className={styles.note ?? ''}
                    type="info"
                    showIcon
                    title="File HTML xem thử được chạy cục bộ trên máy của bạn trong khung cô lập. Hãy dùng file tự chứa CSS và JavaScript; tài nguyên bên ngoài bị chặn."
                  />
                </Card>
                <Card title={localTitle} extra={imported && <Typography.Text type="secondary">{imported.fileName}</Typography.Text>}>
                  {localPreview ? (
                    <iframe
                      className={styles.preview}
                      loading="lazy"
                      title={`Mô phỏng ${localTitle}`}
                      srcDoc={localPreview}
                      sandbox="allow-scripts"
                      referrerPolicy="no-referrer"
                    />
                  ) : (
                    <Empty description="Chưa có file HTML. Hãy đặt tên thuật toán và nhập file để xem." />
                  )}
                </Card>
              </Space>
            ),
          },
        ]}
      />

      <Modal
        title={editorMode === 'new' ? 'Thêm thuật toán mô phỏng' : 'Chỉnh sửa thuật toán mô phỏng'}
        open={editorMode !== null}
        onCancel={() => { setEditorMode(null); setEditorInitial(null); }}
        footer={null}
        width={680}
        destroyOnHidden
      >
        {modalLoading || !editorInitial ? (
          <Skeleton active paragraph={{ rows: 5 }} />
        ) : (
          <AlgorithmEditorForm
            key={editorMode ?? 'closed'}
            initialValues={editorInitial}
            busy={saveMutation.isPending}
            onCancel={() => { setEditorMode(null); setEditorInitial(null); }}
            onSubmit={(data) => saveMutation.mutate({
              ...(editorMode && editorMode !== 'new' ? { id: editorMode } : {}),
              input: data,
            })}
            onUploadMessage={(kind, text) => void message[kind](text)}
          />
        )}
      </Modal>
    </div>
  );
}
