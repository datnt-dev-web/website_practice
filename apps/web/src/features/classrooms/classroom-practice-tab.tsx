'use client';

/**
 * Tab Kho luyện đề trong lớp học: hiển thị bảng danh sách đề kèm cột trạng thái Đã làm/Chưa làm,
 * hạn nộp, số lần làm tối đa, nút Xem lại bài làm và trình soạn đề toàn màn hình cho giáo viên.
 */

import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { App, Button, Card, Empty, Popconfirm, Space, Table, Tag, Typography } from 'antd';
import { CalendarClock, Clock, Edit3, Eye, Play, Plus, Trash2 } from 'lucide-react';
import type { ClassroomPracticeInput, ClassroomPracticeSet, PracticeSubmissionReview } from '@starter/shared';
import { apiRequest } from '../../services/api';
import { useSidebarFocus } from '../../components/layout/dashboard-shell';
import { PracticeSetEditorModal } from './practice-set-editor-modal';
import { PracticeSessionRunner } from './practice-session-runner';

/** Quản lý kho đề luyện tập, xem lại bài nộp và tham gia làm đề thuộc lớp học. */
export function ClassroomPracticeTab({
  classroomId,
  canManage,
}: {
  classroomId: string;
  canManage: boolean;
}) {
  const { message } = App.useApp();
  const queryClient = useQueryClient();
  const setSidebarFocus = useSidebarFocus();
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingSet, setEditingSet] = useState<ClassroomPracticeSet | null>(null);
  const [activeSet, setActiveSet] = useState<ClassroomPracticeSet | null>(null);
  const [reviewState, setReviewState] = useState<{ set: ClassroomPracticeSet; review: PracticeSubmissionReview } | null>(null);
  const [loadingReviewId, setLoadingReviewId] = useState<string | null>(null);

  useEffect(() => () => setSidebarFocus(false), [setSidebarFocus]);

  const practiceQuery = useQuery({
    queryKey: ['classroom-practice-sets', classroomId],
    queryFn: () => apiRequest<ClassroomPracticeSet[]>(`/classrooms/${classroomId}/practice-sets`),
  });

  const saveMutation = useMutation({
    mutationFn: (payload: { setId?: string; input: ClassroomPracticeInput }) =>
      payload.setId
        ? apiRequest<ClassroomPracticeSet>(`/classrooms/${classroomId}/practice-sets/${payload.setId}`, {
            method: 'PATCH',
            body: JSON.stringify(payload.input),
          })
        : apiRequest<ClassroomPracticeSet>(`/classrooms/${classroomId}/practice-sets`, {
            method: 'POST',
            body: JSON.stringify(payload.input),
          }),
    onSuccess: (_res, variables) => {
      message.success(variables.setId ? 'Đã cập nhật đề luyện tập.' : 'Đã tạo đề luyện tập cho lớp.');
      setEditorOpen(false);
      setEditingSet(null);
      void queryClient.invalidateQueries({ queryKey: ['classroom-practice-sets', classroomId] });
      void queryClient.invalidateQueries({ queryKey: ['classroom-results', classroomId] });
    },
    onError: (error) => {
      message.error(error instanceof Error ? error.message : 'Không lưu được đề luyện tập.');
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (setId: string) =>
      apiRequest<{ deleted: boolean }>(`/classrooms/${classroomId}/practice-sets/${setId}`, { method: 'DELETE' }),
    onSuccess: () => {
      message.success('Đã xóa đề luyện tập.');
      void queryClient.invalidateQueries({ queryKey: ['classroom-practice-sets', classroomId] });
      void queryClient.invalidateQueries({ queryKey: ['classroom-results', classroomId] });
    },
    onError: (error) => {
      message.error(error instanceof Error ? error.message : 'Không xóa được đề luyện tập.');
    },
  });

  async function openReview(item: ClassroomPracticeSet) {
    setLoadingReviewId(item.id);
    try {
      const response = await apiRequest<PracticeSubmissionReview>(
        `/classrooms/${classroomId}/practice-sets/${item.id}/my-submission`,
      );
      setReviewState({ set: item, review: response.data });
      setSidebarFocus(true);
    } catch (error) {
      message.error(error instanceof Error ? error.message : 'Không tải được bài làm đã nộp.');
    } finally {
      setLoadingReviewId(null);
    }
  }

  if (reviewState) {
    return (
      <PracticeSessionRunner
        key={`review-${reviewState.set.id}-${reviewState.review.submissionId}`}
        classroomId={classroomId}
        practiceSet={reviewState.set}
        reviewSubmission={reviewState.review}
        canManage={canManage}
        onExit={() => {
          setReviewState(null);
          setSidebarFocus(false);
        }}
      />
    );
  }

  if (activeSet) {
    return (
      <PracticeSessionRunner
        key={activeSet.id}
        classroomId={classroomId}
        practiceSet={activeSet}
        canManage={canManage}
        onExit={() => {
          setActiveSet(null);
          setSidebarFocus(false);
          void queryClient.invalidateQueries({ queryKey: ['classroom-practice-sets', classroomId] });
        }}
      />
    );
  }

  const sets = practiceQuery.data?.data ?? [];

  return (
    <Space orientation="vertical" size={16} style={{ width: '100%' }}>
      {canManage ? (
        <Space style={{ width: '100%', justifyContent: 'space-between' }} wrap>
          <Typography.Text type="secondary">
            Tạo đề luyện tập kết hợp trắc nghiệm và tự luận (IDE Python có gợi ý &amp; Run/Debug) cho học sinh trong lớp.
          </Typography.Text>
          <Button
            type="primary"
            icon={<Plus size={15} />}
            onClick={() => {
              setEditingSet(null);
              setEditorOpen(true);
            }}
          >
            Tạo đề luyện tập
          </Button>
        </Space>
      ) : null}

      <Card>
        <Table<ClassroomPracticeSet>
          rowKey="id"
          loading={practiceQuery.isLoading}
          dataSource={sets}
          pagination={false}
          scroll={{ x: 860 }}
          locale={{ emptyText: <Empty description="Chưa có đề luyện tập nào trong lớp này." /> }}
          columns={[
            {
              title: 'Kho luyện đề',
              render: (_value, item) => {
                const mcqCount = item.questions.filter((q) => q.type === 'mcq').length;
                const essayCount =
                  item.questions.length > 0
                    ? item.questions.filter((q) => q.type === 'essay').length
                    : item.problems.length;
                const totalCount = mcqCount + essayCount;
                const isExpired = Boolean(item.dueAt && Date.now() > Date.parse(item.dueAt));

                return (
                  <Space orientation="vertical" size={4}>
                    <Typography.Text strong>{item.title}</Typography.Text>
                    {item.description ? (
                      <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                        {item.description}
                      </Typography.Text>
                    ) : null}
                    <Space wrap size={6}>
                      <Tag icon={<Clock size={12} />}>{`${item.durationMinutes} phút`}</Tag>
                      <Tag color="blue">{`${totalCount} câu`}</Tag>
                      {mcqCount > 0 ? <Tag>{`${mcqCount} trắc nghiệm`}</Tag> : null}
                      {essayCount > 0 ? <Tag color="purple">{`${essayCount} tự luận`}</Tag> : null}
                      {item.dueAt ? (
                        <Tag color={isExpired ? 'error' : 'gold'} icon={<CalendarClock size={12} />}>
                          {`Hạn: ${new Date(item.dueAt).toLocaleString('vi-VN')}`}
                        </Tag>
                      ) : null}
                      {item.maxAttempts ? (
                        <Tag>{`Tối đa ${item.maxAttempts} lần (đã làm ${item.attemptCount ?? 0})`}</Tag>
                      ) : null}
                    </Space>
                  </Space>
                );
              },
            },
            {
              title: 'Mở đề',
              dataIndex: 'status',
              width: 110,
              render: (value: ClassroomPracticeSet['status']) => (
                <Tag color={value === 'open' ? 'green' : 'default'}>
                  {value === 'open' ? 'Đang mở' : 'Đã đóng'}
                </Tag>
              ),
            },
            {
              title: 'Trạng thái',
              width: 220,
              render: (_value, item) => {
                if (item.myStatus === 'submitted') {
                  const sub = item.lastSubmission;
                  return (
                    <Space orientation="vertical" size={2}>
                      <Space size={4} wrap>
                        <Tag color="success">Đã làm</Tag>
                        {sub?.teacherScore !== null && sub?.teacherScore !== undefined ? (
                          <Tag color="cyan">{`GV: ${sub.teacherScore}đ`}</Tag>
                        ) : null}
                      </Space>
                      {sub ? (
                        <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                          {[
                            sub.totalMcq > 0 ? `TN: ${sub.correctCount}/${sub.totalMcq} (${sub.score}/${sub.maxScore}đ)` : null,
                            sub.essayTotal > 0 ? `TL: ${sub.essayPassedCount}/${sub.essayTotal}` : null,
                          ]
                            .filter(Boolean)
                            .join(' · ')}
                        </Typography.Text>
                      ) : null}
                    </Space>
                  );
                }
                return <Tag>Chưa làm</Tag>;
              },
            },
            {
              title: 'Thao tác',
              width: canManage ? 300 : 210,
              render: (_value, item) => {
                const totalCount = item.questions.length > 0 ? item.questions.length : item.problems.length;
                const expired = Boolean(item.dueAt && Date.now() > Date.parse(item.dueAt));
                const attemptsUsed = item.attemptCount ?? 0;
                const exhausted = Boolean(item.maxAttempts && attemptsUsed >= item.maxAttempts);
                const blockedForStudent = !canManage && (item.status !== 'open' || expired || exhausted);

                return (
                  <Space wrap>
                    <Button
                      type="primary"
                      size="small"
                      icon={<Play size={13} />}
                      disabled={blockedForStudent || totalCount === 0}
                      onClick={() => {
                        setActiveSet(item);
                        setSidebarFocus(true);
                      }}
                    >
                      {item.myStatus === 'submitted' ? 'Làm lại' : 'Làm đề'}
                    </Button>
                    {item.myStatus === 'submitted' ? (
                      <Button
                        size="small"
                        icon={<Eye size={13} />}
                        loading={loadingReviewId === item.id}
                        onClick={() => {
                          void openReview(item);
                        }}
                      >
                        Xem lại
                      </Button>
                    ) : null}
                    {canManage ? (
                      <>
                        <Button
                          size="small"
                          icon={<Edit3 size={13} />}
                          onClick={() => {
                            setEditingSet(item);
                            setEditorOpen(true);
                          }}
                        >
                          Sửa
                        </Button>
                        <Popconfirm
                          title="Xóa đề luyện tập này?"
                          okText="Xóa"
                          cancelText="Hủy"
                          onConfirm={() => deleteMutation.mutate(item.id)}
                        >
                          <Button size="small" danger icon={<Trash2 size={13} />} loading={deleteMutation.isPending} />
                        </Popconfirm>
                      </>
                    ) : null}
                  </Space>
                );
              },
            },
          ]}
        />
      </Card>

      <PracticeSetEditorModal
        open={editorOpen}
        classroomId={classroomId}
        initialSet={editingSet}
        busy={saveMutation.isPending}
        onCancel={() => {
          setEditorOpen(false);
          setEditingSet(null);
        }}
        onSubmit={(input) =>
          saveMutation.mutate(editingSet ? { setId: editingSet.id, input } : { input })
        }
      />
    </Space>
  );
}
