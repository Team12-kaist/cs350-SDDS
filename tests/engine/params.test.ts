import { describe, expect, it } from 'vitest';
import { DEFAULT_PARAMS, validateParams } from '../../engine/index.ts';

describe('parameters (SRS 3.5.3, MNT-03)', () => {
  it('accepts the default values', () => {
    expect(validateParams(DEFAULT_PARAMS)).toEqual([]);
  });

  it('rejects values outside the allowed range', () => {
    expect(validateParams({ waveIntervalMin: 10 })).not.toEqual([]);
    expect(validateParams({ defaultCapacity: 2.5 })).not.toEqual([]);
  });

  it('requires the regrouping lock margin to be greater than the loading time', () => {
    expect(validateParams({ loadingTimeMin: 10, regroupingLockMarginMin: 10 })).not.toEqual([]);
  });
});
