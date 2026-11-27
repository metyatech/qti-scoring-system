import React, { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createRoot, Root } from 'react-dom/client';
import RubricScoringControl from '@/components/RubricScoringControl';
import type { QtiItem, QtiRubricCriterion } from '@/utils/qtiParsing';

const baseCriterion: QtiRubricCriterion = { index: 1, points: 1, text: 'Provides any answer' };

const makeItem = (type: QtiItem['type']): QtiItem => ({
  identifier: 'item-1',
  title: 'Item 1',
  type,
  promptHtml: '<p>prompt</p>',
  choices: type === 'choice' ? [{ identifier: 'A', text: 'A' }] : [],
  rubric: [baseCriterion],
  candidateExplanationHtml: null,
});

const setupContainer = () => {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  return { container, root };
};

describe('RubricScoringControl', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    const setup = setupContainer();
    container = setup.container;
    root = setup.root;
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
    delete (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT;
    vi.restoreAllMocks();
  });

  it('renders a read-only auto-score badge for choice items and no toggle buttons', () => {
    const onChange = vi.fn();
    act(() => {
      root.render(
        <RubricScoringControl item={makeItem('choice')} criterion={baseCriterion} value={true} onChange={onChange} />
      );
    });

    const buttons = Array.from(container.querySelectorAll('button')).filter((button) => {
      const text = (button.textContent ?? '').trim();
      return text === '〇' || text === '×';
    });
    expect(buttons).toHaveLength(0);

    const badge = container.querySelector('[data-testid="rubric-choice-badge"]');
    expect(badge).not.toBeNull();
    expect(badge?.textContent).toContain('自動採点結果');
    expect(badge?.textContent).toContain('○');
    expect(container.textContent).toContain('編集不可');
  });

  it('renders the "正答に変更" button for cloze items that are still false', () => {
    const onChange = vi.fn();
    act(() => {
      root.render(
        <RubricScoringControl item={makeItem('cloze')} criterion={baseCriterion} value={false} onChange={onChange} />
      );
    });

    const upgradeButton = container.querySelector('button');
    expect(upgradeButton).not.toBeNull();
    expect(upgradeButton?.textContent).toContain('正答に変更');
    expect(container.textContent).not.toContain('正答から誤答には変更できません');

    const crossButton = Array.from(container.querySelectorAll('button')).find(
      (button) => (button.textContent ?? '').trim() === '×'
    );
    expect(crossButton).toBeUndefined();

    act(() => {
      upgradeButton?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });

    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenCalledWith(true);
    expect(onChange).not.toHaveBeenCalledWith(false);
  });

  it('locks a cloze control when the true value is auto-grading protected', () => {
    const onChange = vi.fn();
    act(() => {
      root.render(
        <RubricScoringControl
          item={makeItem('cloze')}
          criterion={baseCriterion}
          value={true}
          autoGradingProtected
          onChange={onChange}
        />
      );
    });

    const buttons = Array.from(container.querySelectorAll('button'));
    expect(buttons).toHaveLength(0);
    expect(container.textContent).toContain('正答から誤答には変更できません');
    expect(container.textContent).not.toContain('正答に変更');
  });

  it('keeps a non-protected true cloze outcome changeable to ×', () => {
    const onChange = vi.fn();
    act(() => {
      root.render(
        <RubricScoringControl item={makeItem('cloze')} criterion={baseCriterion} value={true} onChange={onChange} />
      );
    });

    expect(container.querySelector('[data-testid="rubric-cloze-correctable"]')).not.toBeNull();
    const crossButton = Array.from(container.querySelectorAll('button')).find(
      (button) => (button.textContent ?? '').trim() === '×'
    );
    expect(crossButton).toBeDefined();

    act(() => {
      crossButton?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    expect(onChange).toHaveBeenCalledWith(false);
    expect(container.textContent).not.toContain('正答から誤答には変更できません');
  });

  it('keeps the 〇 / × toggle for descriptive items', () => {
    const onChange = vi.fn();
    act(() => {
      root.render(
        <RubricScoringControl
          item={makeItem('descriptive')}
          criterion={baseCriterion}
          value={true}
          onChange={onChange}
        />
      );
    });

    const circleButton = Array.from(container.querySelectorAll('button')).find(
      (button) => (button.textContent ?? '').trim() === '〇'
    );
    const crossButton = Array.from(container.querySelectorAll('button')).find(
      (button) => (button.textContent ?? '').trim() === '×'
    );
    expect(circleButton).toBeDefined();
    expect(crossButton).toBeDefined();

    act(() => {
      crossButton?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    expect(onChange).toHaveBeenCalledWith(false);
  });

  it.each([
    ['descriptive', true, false, 2],
    ['choice', true, true, 0],
    ['cloze', true, true, 0],
    ['cloze', false, false, 1],
  ] as const)('renders examples with the existing %s control mode', (type, value, locked, expectedButtonCount) => {
    const onChange = vi.fn();
    const criterion: QtiRubricCriterion = {
      ...baseCriterion,
      examples: ['first <example> & text', 'second example'],
    };
    act(() => {
      root.render(
        <RubricScoringControl
          item={makeItem(type)}
          criterion={criterion}
          value={value}
          autoGradingProtected={locked}
          onChange={onChange}
          saveStatus="saved"
          saveStatusTestId="example-save-status"
        />
      );
    });

    const list = container.querySelector('ul');
    expect(list).not.toBeNull();
    expect(list?.parentElement?.textContent).toContain('具体例（これらに限らない）');
    expect(Array.from(list?.querySelectorAll('li') ?? []).map((li) => li.textContent)).toEqual([
      'first <example> & text',
      'second example',
    ]);
    expect(container.querySelectorAll('li')).toHaveLength(2);
    expect(container.querySelectorAll('button')).toHaveLength(expectedButtonCount);
    expect(container.textContent).toContain('[1] Provides any answer');
    expect(container.textContent).toContain('保存しました');
    expect(onChange).not.toHaveBeenCalled();
  });

  it('does not change the existing markup when a criterion has no examples', () => {
    act(() => {
      root.render(
        <RubricScoringControl item={makeItem('descriptive')} criterion={baseCriterion} value={undefined} onChange={vi.fn()} />
      );
    });
    expect(container.querySelector('ul')).toBeNull();
    expect(container.textContent).not.toContain('具体例（これらに限らない）');
    expect(container.querySelectorAll('button')).toHaveLength(2);
  });

  it('renders undefined as "未判定" for cloze items (never as ×)', () => {
    // Fix #3: an undefined outcome on a cloze rubric is a SCORE-only "undetermined"
    // state, not a wrong answer. The control must show "現在: 未判定" (neutral
    // gray) and an "正答に変更" upgrade button, and must NOT render the
    // "現在: ×" / "誤答" red badge used for explicitly false outcomes.
    const onChange = vi.fn();
    act(() => {
      root.render(
        <RubricScoringControl
          item={makeItem('cloze')}
          criterion={baseCriterion}
          value={undefined}
          onChange={onChange}
        />
      );
    });

    // The undetermined badge is rendered, the upgradeable (×) badge is not.
    expect(container.querySelector('[data-testid="rubric-cloze-undetermined"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="rubric-cloze-upgradeable"]')).toBeNull();

    // Label semantics: "未判定" present, "現在: ×" absent, "誤答" absent.
    expect(container.textContent).toContain('現在: 未判定');
    expect(container.textContent).not.toContain('現在: ×');
    expect(container.textContent).not.toContain('誤答');

    // The one-way "正答に変更" upgrade button is still exposed for undefined.
    const upgradeButton = container.querySelector('button');
    expect(upgradeButton).not.toBeNull();
    expect(upgradeButton?.textContent).toContain('正答に変更');

    act(() => {
      upgradeButton?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenCalledWith(true);
  });
});
