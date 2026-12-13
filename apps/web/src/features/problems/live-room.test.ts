import { describe, expect, it } from 'vitest';
import { canWriteLiveRoom, DRAFT_AUTOSAVE_DELAY_MS, liveRoomChannel } from './live-room';

describe('live room', () => {
  const teacherIds = new Set(['teacher-1']);

  it('builds one channel name per student room', () => {
    expect(liveRoomChannel('class-1', 'problem-1', 'student-a')).toBe(
      'classroom-problem-live:class-1:problem-1:student:student-a',
    );
  });

  it('lets only the owning student and teachers write a student room', () => {
    expect(canWriteLiveRoom('student-a', 'student-a', teacherIds)).toBe(true);
    expect(canWriteLiveRoom('student-a', 'student-b', teacherIds)).toBe(false);
    expect(canWriteLiveRoom('student-a', 'teacher-1', teacherIds)).toBe(true);
  });

  it('exposes the draft autosave delay', () => {
    expect(DRAFT_AUTOSAVE_DELAY_MS).toBe(1500);
  });
});
