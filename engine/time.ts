import type { Shift } from './types.ts';

/** Simulation time = minutes since the start of the run (Monday 00:00). */
export const MIN_PER_DAY = 1440;
const DAY_NAMES = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

export const dayOfWeek = (t: number): number => ((Math.floor(t / MIN_PER_DAY) % 7) + 7) % 7;
export const timeOfDay = (t: number): number => ((t % MIN_PER_DAY) + MIN_PER_DAY) % MIN_PER_DAY;

export function parseHHMM(s: string): number {
  const m = /^(\d{1,2}):(\d{2})$/.exec(s);
  if (!m) throw new Error(`Invalid time format: ${s}`);
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h > 24 || min > 59 || (h === 24 && min !== 0)) throw new Error(`Invalid time: ${s}`);
  return h * 60 + min;
}

/** 24-hour format (SRS 2.2.2). Example: "D2(Tue) 13:05" */
export function formatSimTime(t: number): string {
  const day = Math.floor(t / MIN_PER_DAY);
  const tod = Math.floor(timeOfDay(t));
  const hh = String(Math.floor(tod / 60)).padStart(2, '0');
  const mm = String(tod % 60).padStart(2, '0');
  return `D${day + 1}(${DAY_NAMES[dayOfWeek(t)]}) ${hh}:${mm}`;
}

/**
 * Absolute [start, end] of the shift that is active at time t, or null if the driver is not on shift.
 * A shift crossing midnight (e.g. 22:00–07:00) is registered on the weekday it starts (FR-DRV-02).
 */
export function activeShiftWindow(shifts: Shift[], t: number): { start: number; end: number } | null {
  const dayStart = t - timeOfDay(t);
  // Check shifts that started today and shifts that started yesterday and cross midnight
  for (const offset of [0, -1]) {
    // Also include night shifts that started the day before the run (Sunday)
    const base = dayStart + offset * MIN_PER_DAY;
    const dow = dayOfWeek(base);
    for (const s of shifts) {
      if (s.dayOfWeek !== dow) continue;
      const start = base + parseHHMM(s.start);
      let end = base + parseHHMM(s.end);
      if (end <= start) end += MIN_PER_DAY;
      if (t >= start && t < end) return { start, end };
    }
  }
  return null;
}

/** First wave time at or after t (aligned to the hour, FR-PLN-01). Returns t if t is a wave time. */
export function nextWaveAtOrAfter(t: number, intervalMin: number): number {
  return Math.ceil(t / intervalMin) * intervalMin;
}
