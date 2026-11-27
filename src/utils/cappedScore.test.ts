import { describe, expect, it } from 'vitest';
import type { QtiResult } from '@/utils/qtiParsing';
import { resolveCappedTestScore } from '@/utils/cappedScore';

const result = (testScore: number | null | undefined, scores: Array<number | undefined>): QtiResult => ({
  fileName: 'result.xml',
  sourcedId: 'candidate-1',
  candidateName: 'Candidate 1',
  testScore,
  itemResults: Object.fromEntries(scores.map((score, index) => [
    `item-${index + 1}`,
    { resultIdentifier: `item-${index + 1}`, response: null, rubricOutcomes: {}, score },
  ])),
});

describe('resolveCappedTestScore', () => {
  it.each([
    [0, 0],
    [50, 50],
    [79, 79],
    [80, 80],
    [81, 80],
    [120, 80],
  ])('clamps stored whole-test SCORE %s to %s', (stored, expected) => {
    expect(resolveCappedTestScore(result(stored, [100]), 80)).toBe(expected);
  });

  it('falls back to exact decimal sums of finite raw item scores when total is absent', () => {
    expect(resolveCappedTestScore(result(undefined, [20.1, 50.2]), 80)).toBe(70.3);
    expect(resolveCappedTestScore(result(null, [50, 70]), 80)).toBe(80);
  });

  it('uses item scores when a persisted total is not parseable and leaves missing scores unknown', () => {
    expect(resolveCappedTestScore(result(Number.NaN, [40, 60]), 80)).toBe(80);
    expect(resolveCappedTestScore(result(null, [undefined, Number.POSITIVE_INFINITY]), 80)).toBeNull();
  });
});
