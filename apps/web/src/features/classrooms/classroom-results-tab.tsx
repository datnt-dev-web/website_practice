'use client';

/**
 * Tab Kết quả & Chấm bài dành cho giáo viên: thống kê tiến độ làm bài tập,
 * xem code học sinh đã nộp, chấm điểm/nhận xét bài luyện đề và xuất bảng điểm CSV.
 */

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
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
  Select,
  Space,
  Statistic,
  Table,
  Tag,
  Typography,
} from 'antd';
import { CheckCircle2, Download, FileCode2, GraduationCap } from 'lucide-react';
import {
  accountName,
  type ClassroomPracticeSet,
  type ClassroomResultsOverview,
  type ClassroomStudentPracticeSubmission,
} from '@starter/shared';
import { apiRequest } from '../../services/api';
import { CodeEditor } from '../../components/common/code-editor';
import { useColorMode } from '../../providers/app-providers';
import { useClassroomResults } from './classroom-problem-overview';

function escapeCsvCell(value: string | number): string {
  const text = String(value);
  return `"${text.replace(/"/g, '""')}"`;
}

/** Bảng tổng hợp tiến độ và công cụ chấm bài dành cho giáo viên. */
export function ClassroomResultsTab({ classroomId }: { classroomId: string }) {
  const { message } = App.useApp();
  const { mode } = useColorMode();
  const queryClient = useQueryClient();

  const [selectedSetId, setSelectedSetId] = useState<string | undefined>(undefined);
  const [inspectProblemModal, setInspectProblemModal] = useState<{
    studentName: string;
    problemTitle: string;
    code: string;
    status: string;
    passedCount: number;
    totalCount: number;
  } | null>(null);
  const [gradingSubmission, setGradingSubmission] = useState<ClassroomStudentPracticeSubmission | null>(null);
  const [teacherScore, setTeacherScore] = useState<number | null>(null);
  const [teacherFeedback, setTeacherFeedback] = useState('');

  const overviewQuery = useClassroomResults(classroomId);

  const practiceSetsQuery = useQuery({
    queryKey: ['classroom-practice-sets', classroomId],
    queryFn: () => apiRequest<ClassroomPracticeSet[]>(`/classrooms/${classroomId}/practice-sets`),
  });

  const activeSetId = selectedSetId ?? overviewQuery.data?.data.practiceSets[0]?.id;
  const selectedSetDetail = (practiceSetsQuery.data?.data ?? []).find((s) => s.id === activeSetId);

  const setSubmissionsQuery = useQuery({
    queryKey: ['classroom-practice-submissions', classroomId, activeSetId],
    enabled: Boolean(activeSetId),
    queryFn: () =>
      apiRequest<ClassroomStudentPracticeSubmission[]>(
        `/classrooms/${classroomId}/practice-sets/${activeSetId}/submissions`,
      ),
  });

  const gradeMutation = useMutation({
    mutationFn: (payload: { submissionId: string; teacherScore: number | null; teacherFeedback: string }) =>
      apiRequest<ClassroomStudentPracticeSubmission>(
        `/classrooms/${classroomId}/practice-sets/${activeSetId}/submissions/${payload.submissionId}`,
        {
          method: 'PATCH',
          body: JSON.stringify({
            teacherScore: payload.teacherScore,
            teacherFeedback: payload.teacherFeedback,
          }),
        },
      ),
    onSuccess: () => {
      message.success('Đã lưu điểm và nhận xét cho học sinh.');
      setGradingSubmission(null);
      void queryClient.invalidateQueries({ queryKey: ['classroom-practice-submissions', classroomId, activeSetId] });
      void queryClient.invalidateQueries({ queryKey: ['classroom-results', classroomId] });
      void queryClient.invalidateQueries({ queryKey: ['classroom-practice-sets', classroomId] });
    },
    onError: (error) => {
      message.error(error instanceof Error ? error.message : 'Không lưu được điểm.');
    },
  });

  const overview = overviewQuery.data?.data;

  function exportCsv() {
    if (!overview) return;
    const headers = [
      'Hoc sinh',
      'Email',
      'Bai tap dat',
      'Tong bai tap',
      'De luyen da nop',
      'Tong de luyen',
      ...overview.practiceSets.map((ps) => `De: ${ps.title}`),
    ];

    const lines = [headers.map(escapeCsvCell).join(',')];
    for (const student of overview.students) {
      const practiceCells = overview.practiceSets.map((ps) => {
        const sub = student.practiceStatuses[ps.id];
        if (!sub) return 'Chua lam';
        const parts = [`Da lam (${sub.attemptCount ?? 1} lan)`];
        if (sub.totalMcq > 0) parts.push(`TN ${sub.score}/${sub.maxScore}`);
        if (sub.essayTotal > 0) parts.push(`TL ${sub.essayPassedCount}/${sub.essayTotal}`);
        if (sub.teacherScore !== null && sub.teacherScore !== undefined) parts.push(`GV ${sub.teacherScore}`);
        return parts.join(' | ');
      });
      lines.push(
        [
          accountName(student.email),
          student.email,
          student.problemStats.passed,
          student.problemStats.total,
          student.practiceStats.submitted,
          student.practiceStats.total,
          ...practiceCells,
        ]
          .map(escapeCsvCell)
          .join(','),
      );
    }

    const csvContent = `\uFEFF${lines.join('\n')}`;
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `bang-diem-lop-${classroomId.slice(0, 8)}.csv`;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  return (
    <Space orientation="vertical" size={16} style={{ width: '100%' }}>
      {overviewQuery.error ? (
        <Alert type="error" showIcon title="Không tải được bảng kết quả lớp học" description={overviewQuery.error.message} />
      ) : null}

      <Space style={{ width: '100%', justifyContent: 'space-between' }} wrap>
        <Space wrap size={16}>
          <Card size="small">
            <Statistic title="Học sinh đang học" value={overview?.students.length ?? 0} loading={overviewQuery.isLoading} />
          </Card>
          <Card size="small">
            <Statistic title="Bài tập trong lớp" value={overview?.problems.length ?? 0} loading={overviewQuery.isLoading} />
          </Card>
          <Card size="small">
            <Statistic title="Đề luyện tập" value={overview?.practiceSets.length ?? 0} loading={overviewQuery.isLoading} />
          </Card>
        </Space>
        <Button icon={<Download size={15} />} disabled={!overview || overview.students.length === 0} onClick={exportCsv}>
          Xuất bảng điểm CSV
        </Button>
      </Space>

      <Card title="Tổng hợp tiến độ học sinh">
        <Table<ClassroomResultsOverview['students'][number]>
          rowKey="userId"
          loading={overviewQuery.isLoading}
          dataSource={overview?.students ?? []}
          pagination={{ pageSize: 12 }}
          scroll={{ x: 820 }}
          locale={{ emptyText: <Empty description="Chưa có học sinh đang hoạt động trong lớp." /> }}
          columns={[
            {
              title: 'Học sinh',
              render: (_v, row) => (
                <Space orientation="vertical" size={0}>
                  <Typography.Text strong>{accountName(row.email)}</Typography.Text>
                  <Typography.Text type="secondary" style={{ fontSize: 12 }}>{row.email}</Typography.Text>
                </Space>
              ),
            },
            {
              title: 'Kho bài tập',
              width: 150,
              render: (_v, row) => (
                <Tag color={row.problemStats.total > 0 && row.problemStats.passed === row.problemStats.total ? 'success' : 'blue'}>
                  {`Đạt ${row.problemStats.passed}/${row.problemStats.total}`}
                </Tag>
              ),
            },
            {
              title: 'Kho luyện đề',
              width: 150,
              render: (_v, row) => (
                <Tag color={row.practiceStats.total > 0 && row.practiceStats.submitted === row.practiceStats.total ? 'success' : 'purple'}>
                  {`Đã nộp ${row.practiceStats.submitted}/${row.practiceStats.total}`}
                </Tag>
              ),
            },
            {
              title: 'Chi tiết bài tập đã nộp (bấm để xem code)',
              render: (_v, row) => {
                const items = (overview?.problems ?? []).filter((p) => Boolean(row.problemStatuses[p.id]));
                if (items.length === 0) return <Typography.Text type="secondary">Chưa nộp bài nào</Typography.Text>;
                return (
                  <Space wrap size={6}>
                    {items.map((problem) => {
                      const st = row.problemStatuses[problem.id]!;
                      return (
                        <Button
                          key={problem.id}
                          size="small"
                          icon={<FileCode2 size={12} />}
                          type={st.status === 'passed' ? 'default' : 'dashed'}
                          onClick={() =>
                            setInspectProblemModal({
                              studentName: accountName(row.email),
                              problemTitle: problem.title,
                              code: st.latestCode ?? '',
                              status: st.status,
                              passedCount: st.passedCount,
                              totalCount: st.totalCount,
                            })
                          }
                        >
                          {`${problem.title.split('.')[0] ?? problem.slug} (${st.passedCount}/${st.totalCount})`}
                        </Button>
                      );
                    })}
                  </Space>
                );
              },
            },
          ]}
        />
      </Card>

      <Card
        title="Chấm bài & Xem chi tiết Luyện đề"
        extra={
          <Select
            style={{ minWidth: 280 }}
            placeholder="Chọn đề luyện tập để chấm"
            value={activeSetId}
            onChange={(val) => setSelectedSetId(val)}
            options={(overview?.practiceSets ?? []).map((ps) => ({ value: ps.id, label: ps.title }))}
          />
        }
      >
        {!activeSetId ? (
          <Empty description="Chưa có đề luyện tập nào trong lớp." />
        ) : (
          <Table<ClassroomStudentPracticeSubmission>
            rowKey="submissionId"
            loading={setSubmissionsQuery.isLoading}
            dataSource={setSubmissionsQuery.data?.data ?? []}
            pagination={{ pageSize: 10 }}
            scroll={{ x: 780 }}
            locale={{ emptyText: <Empty description="Chưa có học sinh nào nộp đề này." /> }}
            columns={[
              {
                title: 'Học sinh',
                render: (_v, row) => accountName(row.email),
              },
              {
                title: 'Lần nộp',
                dataIndex: 'attemptNumber',
                width: 90,
                render: (n: number) => `Lần ${n}`,
              },
              {
                title: 'Trắc nghiệm',
                render: (_v, row) =>
                  row.totalMcq > 0 ? `${row.correctCount}/${row.totalMcq} (${row.score}/${row.maxScore}đ)` : 'Không có',
              },
              {
                title: 'Tự luận',
                render: (_v, row) =>
                  row.essayTotal > 0 ? `${row.essayPassedCount}/${row.essayTotal} đạt check` : 'Không có',
              },
              {
                title: 'Điểm giáo viên',
                render: (_v, row) =>
                  row.teacherScore !== null ? (
                    <Tag color="cyan" icon={<CheckCircle2 size={12} />}>{`${row.teacherScore} điểm`}</Tag>
                  ) : (
                    <Tag>Chưa chấm</Tag>
                  ),
              },
              {
                title: 'Thời gian nộp',
                dataIndex: 'submittedAt',
                render: (val: string) => new Date(val).toLocaleString('vi-VN'),
              },
              {
                title: 'Thao tác',
                render: (_v, row) => (
                  <Button
                    type="primary"
                    size="small"
                    icon={<GraduationCap size={14} />}
                    onClick={() => {
                      setGradingSubmission(row);
                      setTeacherScore(row.teacherScore);
                      setTeacherFeedback(row.teacherFeedback ?? '');
                    }}
                  >
                    Xem &amp; Chấm
                  </Button>
                ),
              },
            ]}
          />
        )}
      </Card>

      <Modal
        open={Boolean(inspectProblemModal)}
        title={inspectProblemModal ? `${inspectProblemModal.studentName} — ${inspectProblemModal.problemTitle}` : ''}
        onCancel={() => setInspectProblemModal(null)}
        footer={<Button onClick={() => setInspectProblemModal(null)}>Đóng</Button>}
        width={760}
      >
        {inspectProblemModal ? (
          <Space orientation="vertical" size={12} style={{ width: '100%' }}>
            <Tag color={inspectProblemModal.status === 'passed' ? 'success' : 'warning'}>
              {`Kết quả gần nhất: ${inspectProblemModal.passedCount}/${inspectProblemModal.totalCount} test`}
            </Tag>
            <CodeEditor
              language="python"
              height={360}
              theme={mode === 'dark' ? 'vs-dark' : 'light'}
              value={inspectProblemModal.code}
              options={{ readOnly: true }}
            />
          </Space>
        ) : null}
      </Modal>

      <Modal
        open={Boolean(gradingSubmission)}
        title={gradingSubmission ? `Chấm bài luyện tập: ${accountName(gradingSubmission.email)}` : ''}
        onCancel={() => setGradingSubmission(null)}
        onOk={() => {
          if (!gradingSubmission) return;
          gradeMutation.mutate({
            submissionId: gradingSubmission.submissionId,
            teacherScore,
            teacherFeedback,
          });
        }}
        okText="Lưu điểm & nhận xét"
        cancelText="Hủy"
        confirmLoading={gradeMutation.isPending}
        width={880}
      >
        {gradingSubmission ? (
          <Space orientation="vertical" size={14} style={{ width: '100%' }}>
            <Space wrap>
              {gradingSubmission.totalMcq > 0 ? (
                <Tag color="blue">
                  {`Trắc nghiệm: ${gradingSubmission.correctCount}/${gradingSubmission.totalMcq} (${gradingSubmission.score}/${gradingSubmission.maxScore}đ)`}
                </Tag>
              ) : null}
              {gradingSubmission.essayTotal > 0 ? (
                <Tag color="purple">
                  {`Tự luận tự động: ${gradingSubmission.essayPassedCount}/${gradingSubmission.essayTotal}`}
                </Tag>
              ) : null}
            </Space>

            {gradingSubmission.essayResults.length > 0 ? (
              <Space orientation="vertical" size={12} style={{ width: '100%' }}>
                {gradingSubmission.essayResults.map((essay, idx) => {
                  const submittedCode = gradingSubmission.essayCodes[essay.questionId] ?? '';
                  const questionInfo = selectedSetDetail?.questions.find((q) => q.id === essay.questionId);
                  return (
                    <Card
                      key={essay.questionId}
                      size="small"
                      title={`Tự luận ${idx + 1}: ${essay.title}`}
                      extra={
                        <Tag color={essay.status === 'passed' || essay.status === 'submitted' ? 'success' : 'warning'}>
                          {essay.message}
                        </Tag>
                      }
                    >
                      {questionInfo?.type === 'essay' ? (
                        <Typography.Paragraph type="secondary" style={{ fontSize: 12 }}>
                          {`Điểm tối đa gợi ý: ${questionInfo.points} điểm`}
                        </Typography.Paragraph>
                      ) : null}
                      {submittedCode.trim() ? (
                        <CodeEditor
                          language="python"
                          height={220}
                          theme={mode === 'dark' ? 'vs-dark' : 'light'}
                          value={submittedCode}
                          options={{ readOnly: true }}
                        />
                      ) : (
                        <Typography.Text type="secondary">Học sinh không nộp code cho câu này.</Typography.Text>
                      )}
                    </Card>
                  );
                })}
              </Space>
            ) : null}

            <Divider style={{ margin: '4px 0' }} />

            <Space wrap style={{ width: '100%' }} size={16}>
              <div>
                <Typography.Text strong style={{ display: 'block', marginBottom: 4 }}>
                  Điểm tổng giáo viên chấm
                </Typography.Text>
                <InputNumber
                  min={0}
                  max={1000}
                  value={teacherScore}
                  onChange={(val) => setTeacherScore(typeof val === 'number' ? val : null)}
                  placeholder="Nhập điểm"
                />
              </div>
              <div style={{ flex: 1, minWidth: 280 }}>
                <Typography.Text strong style={{ display: 'block', marginBottom: 4 }}>
                  Nhận xét cho học sinh
                </Typography.Text>
                <Input.TextArea
                  rows={2}
                  maxLength={2000}
                  value={teacherFeedback}
                  onChange={(event) => setTeacherFeedback(event.target.value)}
                  placeholder="Nhận xét về thuật toán, độ phức tạp hoặc lỗi cần khắc phục..."
                />
              </div>
            </Space>
          </Space>
        ) : null}
      </Modal>
    </Space>
  );
}
