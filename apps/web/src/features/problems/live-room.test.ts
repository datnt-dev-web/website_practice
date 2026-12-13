import { describe, expect, it } from 'vitest';
import { DRAFT_AUTOSAVE_DELAY_MS, liveRoomChannel } from './live-room';

describe('live room', () => {
  it('builds one shared channel name per classroom problem', () => {
    expect(liveRoomChannel('class-1', 'problem-1')).toBe('classroom-problem-room:class-1:problem-1');
  });

  it('exposes the draft autosave delay', () => {
    expect(DRAFT_AUTOSAVE_DELAY_MS).toBe(1500);
  });
});
