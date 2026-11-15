import { describe, expect, it } from 'vitest';
import { activeShiftWindow, formatSimTime } from '../../engine/index.ts';

const DAY = 1440;

describe('shifts (FR-DRV-02)', () => {
  const day = [{ dayOfWeek: 0, start: '07:00', end: '16:00' }];
  const night = [{ dayOfWeek: 0, start: '22:00', end: '07:00' }];

  it('detects a normal shift', () => {
    expect(activeShiftWindow(day, 8 * 60)).toEqual({ start: 7 * 60, end: 16 * 60 });
    expect(activeShiftWindow(day, 17 * 60)).toBeNull();
  });

  it('supports shifts crossing midnight', () => {
    expect(activeShiftWindow(night, 23 * 60)).toEqual({ start: 22 * 60, end: DAY + 7 * 60 });
    expect(activeShiftWindow(night, DAY + 3 * 60)).toEqual({ start: 22 * 60, end: DAY + 7 * 60 });
    expect(activeShiftWindow(night, DAY + 8 * 60)).toBeNull();
  });

  it('formats time in 24-hour format', () => {
    expect(formatSimTime(DAY + 13 * 60 + 5)).toBe('D2(Tue) 13:05');
  });
});
