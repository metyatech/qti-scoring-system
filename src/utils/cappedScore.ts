import { parseExactDecimal, sumAndCapScores } from 'qti-xml-core';
import type { QtiResult } from '@/utils/qtiParsing';

/**
 * Resolve a capped whole-test total from the persisted test SCORE first, then
 * the available raw item SCORE values. A missing total stays unknown when no
 * item has a finite SCORE.
 */
export const resolveCappedTestScore = (result: QtiResult, cap: number): number | null => {
  const storedScore = result.testScore;
  if (typeof storedScore === 'number' && Number.isFinite(storedScore)) {
    const decimal = parseExactDecimal(String(storedScore));
    if (decimal) return Number(sumAndCapScores([decimal], cap));
  }

  const itemScores = Object.values(result.itemResults)
    .map((itemResult) => itemResult.score)
    .filter((score): score is number => typeof score === 'number' && Number.isFinite(score))
    .map((score) => parseExactDecimal(String(score)))
    .filter((score): score is NonNullable<typeof score> => score !== null);

  return itemScores.length > 0 ? Number(sumAndCapScores(itemScores, cap)) : null;
};
