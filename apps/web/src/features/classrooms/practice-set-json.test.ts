import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parsePracticeSetImportJson, serializePracticeSetExportJson } from './practice-set-json';

describe('practice-set-json', () => {
  it('nhập thành công bộ 12 bài Tin học 11 từ tệp JSON mẫu', () => {
    const raw = readFileSync(resolve(process.cwd(), 'infra/data/de-on-tap-python-tin11.json'), 'utf8');
    const parsed = parsePracticeSetImportJson(raw, new Set());

    expect(parsed.title).toBe('Ôn tập Python - Tin học 11 (Phiếu luyện tập)');
    expect(parsed.questions).toHaveLength(12);
    expect(parsed.questions.every((q) => q.type === 'essay')).toBe(true);
    expect(parsed.questions[0]?.id).not.toBe('11111111-1111-4111-8111-000000000001');
  });

  it('loại bỏ sourceProblemId không thuộc lớp học hiện tại khi nhập JSON', () => {
    const allowedId = '11111111-1111-4111-8111-111111111111';
    const foreignId = '22222222-2222-4222-8222-222222222222';
    const raw = JSON.stringify({
      title: 'Đề kiểm tra',
      description: '',
      durationMinutes: 30,
      status: 'open',
      dueAt: null,
      maxAttempts: null,
      problemIds: [allowedId, foreignId],
      questions: [
        {
          id: '33333333-3333-4333-8333-333333333333',
          type: 'essay',
          title: 'Bài hợp lệ',
          promptMd: 'Đề bài 1',
          starterCode: '',
          points: 2,
          sourceProblemId: allowedId,
        },
        {
          id: '44444444-4444-4444-8444-444444444444',
          type: 'essay',
          title: 'Bài lớp khác',
          promptMd: 'Đề bài 2',
          starterCode: '',
          points: 2,
          sourceProblemId: foreignId,
        },
      ],
    });

    const parsed = parsePracticeSetImportJson(raw, new Set([allowedId]));
    expect(parsed.problemIds).toEqual([allowedId]);
    expect(parsed.questions[0]?.type === 'essay' && parsed.questions[0].sourceProblemId).toBe(allowedId);
    expect(parsed.questions[1]?.type === 'essay' && parsed.questions[1].sourceProblemId).toBeNull();

    const exported = serializePracticeSetExportJson(parsed);
    const reparsed = parsePracticeSetImportJson(exported, new Set([allowedId]));
    expect(reparsed.title).toBe('Đề kiểm tra');
    expect(reparsed.questions).toHaveLength(2);
  });

  it('báo lỗi rõ ràng khi JSON sai cú pháp hoặc thiếu câu hỏi', () => {
    expect(() => parsePracticeSetImportJson('{bad json')).toThrow('Tệp JSON không hợp lệ');
    expect(() =>
      parsePracticeSetImportJson(JSON.stringify({ title: 'Đề rỗng', questions: [], problemIds: [] })),
    ).toThrow('Dữ liệu đề không đúng định dạng');
  });
});
