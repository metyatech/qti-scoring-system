import React from "react";
import type { QtiItem, QtiRubricCriterion } from "@/utils/qtiParsing";

type RubricValue = boolean | undefined;

export type RubricScoringControlProps = {
  item: QtiItem;
  criterion: QtiRubricCriterion;
  value: RubricValue;
  autoGradingProtected?: boolean;
  onChange: (value: boolean) => void;
  /**
   * Save feedback for this single criterion. The parent owns the optimistic UI
   * state ("保存中..." / "保存しました") and passes the current status string
   * through here so the badge is rendered consistently across views.
   */
  saveStatus?: "saving" | "saved";
  /**
   * Identifier used for the save-status test id so existing e2e fixtures keep
   * working. Required when `saveStatus` is rendered.
   */
  saveStatusTestId?: string;
};

/**
 * Shared rubric-scoring control. The presentation branches on `item.type`:
 *
 * - `choice` items expose a `qti-choice-interaction` and are auto-scored by
 *   the apply-to-qti-results pipeline. The GUI MUST NOT offer a clickable
 *   toggle for the rubric; it only shows the saved auto-score plus a small
 *   "編集不可" hint. The user can still edit the comment textarea.
 * - `cloze` items expose `qti-text-entry-interaction` and may be partially
 *   correct. A true outcome is locked only when `autoGradingProtected` says
 *   the AI前自動採点 snapshot had it as correct; otherwise a scorer can
 *   change it to ×. `false`/`undefined` can still be changed to ○. The three
 *   states are kept visually distinct: `true` shows ○,
 *   `false` shows ×, and `undefined` shows a neutral "未判定" — undefined is
 *   NOT a wrong answer (the criterion is simply undetermined for a SCORE-only
 *   file), so it must never be rendered as × / 誤答.
 * - everything else (`descriptive`) keeps the original 〇 / × toggle.
 */
export default function RubricScoringControl({
  item,
  criterion,
  value,
  autoGradingProtected = false,
  onChange,
  saveStatus,
  saveStatusTestId,
}: RubricScoringControlProps) {
  const hasExamples = Boolean(criterion.examples && criterion.examples.length > 0);
  const rowClassName = `${hasExamples ? "flex flex-wrap items-start" : "flex items-center"} gap-2`;

  const renderSaveStatus = () => {
    if (!saveStatus) return null;
    return (
      <span
        className={`text-xs ${saveStatus === "saving" ? "text-gray-500" : "text-green-600"}`}
        data-testid={saveStatusTestId}
        aria-live="polite"
      >
        {saveStatus === "saving" ? "保存中..." : "保存しました"}
      </span>
    );
  };

  const renderCriterionLabel = (): React.JSX.Element => {
    const label = (
      <span className="text-xs text-gray-700">
        [{criterion.points}] {criterion.text}
      </span>
    );

    if (!hasExamples) return label;

    return (
      <div className="min-w-0 flex-1">
        {label}{" "}
        <details className="group inline">
          <summary className="inline-block cursor-pointer rounded-sm text-xs font-normal text-gray-700 underline decoration-gray-400 underline-offset-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700">
            <span aria-hidden="true" className="mr-1 inline-block group-open:rotate-90">▸</span>
            具体例
          </summary>
          <div className="min-w-0 whitespace-normal break-words pl-4 pt-1 text-xs text-gray-600">
            <span>具体例（これらに限らない）</span>
            <ul className="list-disc whitespace-normal break-words pl-5">
              {criterion.examples?.map((example, index) => (
                <li key={`${index}-${example}`} className="break-words">{example}</li>
              ))}
            </ul>
          </div>
        </details>
      </div>
    );
  };

  if (item.type === "choice") {
    const met = value === true;
    return (
      <div className={rowClassName} data-testid="rubric-choice-readonly">
        <span
          className={`px-2 py-1 rounded text-xs border ${
            met
              ? "bg-green-600 text-white border-green-600"
              : "bg-red-600 text-white border-red-600"
          }`}
          data-testid="rubric-choice-badge"
        >
          自動採点結果: {met ? "○" : "×"}
        </span>
        <span className="text-xs text-gray-500">編集不可</span>
        {renderCriterionLabel()}
        {renderSaveStatus()}
      </div>
    );
  }

  if (item.type === "cloze") {
    if (value === true && autoGradingProtected) {
      return (
        <div className={rowClassName} data-testid="rubric-cloze-locked">
          <span className="px-2 py-1 rounded text-xs border bg-green-600 text-white border-green-600">
            現在: ○
          </span>
          <span className="text-xs text-gray-500">正答から誤答には変更できません</span>
          {renderCriterionLabel()}
          {renderSaveStatus()}
        </div>
      );
    }
    if (value === true) {
      return (
        <div className={rowClassName} data-testid="rubric-cloze-correctable">
          <button
            type="button"
            onClick={() => onChange(true)}
            className="px-2 py-1 rounded text-xs border bg-green-600 text-white border-green-600"
          >
            〇
          </button>
          <button
            type="button"
            onClick={() => onChange(false)}
            className="px-2 py-1 rounded text-xs border bg-white text-gray-600 border-gray-300 hover:bg-red-50"
          >
            ×
          </button>
          {renderCriterionLabel()}
          {renderSaveStatus()}
        </div>
      );
    }
    // `false` (explicitly wrong) and `undefined` (undetermined, e.g. a
    // SCORE-only file) expose the existing "正答に変更" upgrade, but they
    // render with distinct, non-color-only labels so undefined is never read as
    // a wrong answer.
    const isUndetermined = value === undefined;
    return (
      <div
        className={rowClassName}
        data-testid={isUndetermined ? "rubric-cloze-undetermined" : "rubric-cloze-upgradeable"}
      >
        <span
          className={`px-2 py-1 rounded text-xs border ${
            isUndetermined
              ? "bg-gray-100 text-gray-700 border-gray-300"
              : "bg-red-600 text-white border-red-600"
          }`}
        >
          {isUndetermined ? "現在: 未判定" : "現在: ×"}
        </span>
        <button
          type="button"
          onClick={() => onChange(true)}
          className="px-2 py-1 rounded text-xs border bg-white text-gray-600 border-gray-300 hover:bg-green-50"
        >
          正答に変更
        </button>
        {renderCriterionLabel()}
        {renderSaveStatus()}
      </div>
    );
  }

  // descriptive (and any future default) — keep the historical 〇 / × toggle.
  return (
    <div className={rowClassName} data-testid="rubric-descriptive">
      <button
        type="button"
        onClick={() => onChange(true)}
        className={`px-2 py-1 rounded text-xs border ${
          value === true
            ? "bg-green-600 text-white border-green-600"
            : "bg-white text-gray-600 border-gray-300"
        }`}
      >
        〇
      </button>
      <button
        type="button"
        onClick={() => onChange(false)}
        className={`px-2 py-1 rounded text-xs border ${
          value === false
            ? "bg-red-600 text-white border-red-600"
            : "bg-white text-gray-600 border-gray-300"
        }`}
      >
        ×
      </button>
      {renderCriterionLabel()}
      {renderSaveStatus()}
    </div>
  );
}
