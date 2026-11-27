import { expect, test } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { withWorkspaceFromPaths } from './utils/workspace';

const renderAssessment = (cap: string | null = '80', itemIdentifiers = ['item-1']) => `<?xml version="1.0" encoding="UTF-8"?>
<qti-assessment-test xmlns="http://www.imsglobal.org/xsd/imsqti_v3p0" identifier="assessment-test" title="Capped manual scoring">
${cap === null ? '' : `  <qti-outcome-declaration identifier="SCORE_CAP" cardinality="single" base-type="float">
    <qti-default-value><qti-value>${cap}</qti-value></qti-default-value>
  </qti-outcome-declaration>`}
  <qti-test-part identifier="part-1" navigation-mode="linear" submission-mode="individual">
    <qti-assessment-section identifier="section-1" title="Section 1" visible="true">
${itemIdentifiers.map((identifier) => `      <qti-assessment-item-ref identifier="${identifier}" href="${identifier}.qti.xml" />`).join('\n')}
    </qti-assessment-section>
  </qti-test-part>
</qti-assessment-test>`;

const renderItem = (identifier = 'item-1') => `<?xml version="1.0" encoding="UTF-8"?>
<qti-assessment-item xmlns="http://www.imsglobal.org/xsd/imsqti_v3p0" identifier="${identifier}" title="Manual scoring with a cap" adaptive="false" time-dependent="false">
  <qti-response-declaration identifier="RESPONSE" cardinality="single" base-type="string" />
  <qti-item-body>
    <p>Explain the response with a clear, readable answer.</p>
    <qti-extended-text-interaction response-identifier="RESPONSE" />
    <qti-rubric-block view="scorer">
${Array.from({ length: 12 }, (_, index) => `      <p>[10] Criterion ${index + 1}: explains an important part of the answer</p>${index < 2 ? `\n      <ul class="scoring-examples"><li>Example ${index + 1} with &amp; escaped text</li><li>${'A longer example that wraps at narrow viewport widths without horizontal scrolling. '.repeat(4)}</li></ul>` : ''}`).join('\n')}
    </qti-rubric-block>
  </qti-item-body>
</qti-assessment-item>`;

const renderResult = (candidate: string, score: number, trueCount: number) => `<?xml version="1.0" encoding="UTF-8"?>
<assessmentResult xmlns="http://www.imsglobal.org/xsd/imsqti_result_v3p0">
  <context sourcedId="${candidate}"><sessionIdentifier sourceID="candidateName" identifier="${candidate}" /></context>
  <testResult identifier="test-1" datestamp="2026-01-01T10:10:00+09:00">
    <outcomeVariable identifier="SCORE" cardinality="single" baseType="float"><value>${score}</value></outcomeVariable>
  </testResult>
  <itemResult identifier="item-1" sequenceIndex="1" datestamp="2026-01-01T10:10:00+09:00" sessionStatus="final">
    <responseVariable identifier="RESPONSE" cardinality="single" baseType="string"><candidateResponse><value>Answer text</value></candidateResponse></responseVariable>
    <outcomeVariable identifier="SCORE" baseType="float"><value>${score}</value></outcomeVariable>
${Array.from({ length: 12 }, (_, index) => `    <outcomeVariable identifier="RUBRIC_${index + 1}_MET" baseType="boolean"><value>${index < trueCount}</value></outcomeVariable>`).join('\n')}
  </itemResult>
</assessmentResult>`;

const getWholeScore = (xml: string) => Number(xml.match(/<testResult[\s\S]*?<outcomeVariable[^>]*identifier="SCORE"[^>]*>[\s\S]*?<value>([^<]+)<\/value>/)?.[1]);
const getItemScore = (xml: string) => Number(xml.match(/<itemResult[\s\S]*?<outcomeVariable[^>]*identifier="SCORE"[^>]*>[\s\S]*?<value>([^<]+)<\/value>/)?.[1]);

test('caps the whole-test total while preserving raw item scores through manual saves', async ({ page }, testInfo) => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'qti-score-cap-e2e-'));
  const assessmentDir = path.join(root, 'assessment');
  const resultsDir = path.join(root, 'results');
  await fs.mkdir(assessmentDir, { recursive: true });
  await fs.mkdir(resultsDir, { recursive: true });
  const resultFiles = [
    path.join(resultsDir, 'assessmentResult-first.xml'),
    path.join(resultsDir, 'assessmentResult-second.xml'),
  ];
  await fs.writeFile(path.join(assessmentDir, 'assessment-test.qti.xml'), renderAssessment());
  await fs.writeFile(path.join(assessmentDir, 'item-1.qti.xml'), renderItem());
  await fs.writeFile(resultFiles[0], renderResult('Candidate One', 100, 10));
  await fs.writeFile(resultFiles[1], renderResult('Candidate Two', 20, 2));

  try {
    await withWorkspaceFromPaths(page, 'E2E Score Cap', assessmentDir, resultFiles, async (workspaceId) => {
      let putRequestCount = 0;
      page.on('request', (request) => {
        if (request.method() === 'PUT' && request.url().includes(`/api/workspaces/${workspaceId}/results`)) {
          putRequestCount += 1;
        }
      });

      await page.goto(`/workspace/${workspaceId}`);
      await page.addStyleTag({ content: 'nextjs-portal { display: none !important; }' });
      await expect(page.getByRole('heading', { name: 'Manual scoring with a cap' })).toBeVisible();
      await expect(page.getByText('得点: 100 / 120')).toBeVisible();
      await page.getByRole('button', { name: '受講者ごと' }).click();
      await expect(page.getByText('合計: 80 / 80')).toBeVisible();

      const candidateCriterionOne = page.getByTestId('rubric-descriptive').filter({ hasText: 'Criterion 1:' });
      const candidateCriterionTwo = page.getByTestId('rubric-descriptive').filter({ hasText: 'Criterion 2:' });
      const candidateCriterionThree = page.getByTestId('rubric-descriptive').filter({ hasText: 'Criterion 3:' });
      const firstDetails = candidateCriterionOne.locator('details');
      const secondDetails = candidateCriterionTwo.locator('details');
      const firstSummary = firstDetails.locator('summary');
      const secondSummary = secondDetails.locator('summary');
      await expect(firstDetails).toHaveCount(1);
      await expect(secondDetails).toHaveCount(1);
      await expect(firstDetails).not.toHaveAttribute('open');
      await expect(secondDetails).not.toHaveAttribute('open');
      await expect(firstSummary).toBeVisible();
      await expect(firstSummary).toHaveText('▸具体例');
      await expect(firstDetails.locator('ul')).toBeHidden();
      await expect(candidateCriterionOne.getByText('[10] Criterion 1: explains an important part of the answer', { exact: true })).toBeVisible();
      await expect(candidateCriterionOne.getByRole('button', { name: '〇' })).toBeVisible();
      await expect(candidateCriterionOne.getByRole('button', { name: '×' })).toBeVisible();
      await expect(candidateCriterionThree.locator('summary')).toHaveCount(0);
      await expect(candidateCriterionThree.getByRole('button', { name: '〇' })).toBeVisible();
      await expect(candidateCriterionThree.getByRole('button', { name: '×' })).toBeVisible();
      const labelBounds = await candidateCriterionOne.getByText('[10] Criterion 1: explains an important part of the answer', { exact: true }).boundingBox();
      const summaryBounds = await firstSummary.boundingBox();
      expect(labelBounds).not.toBeNull();
      expect(summaryBounds).not.toBeNull();
      expect(Math.abs((summaryBounds?.y ?? 0) - (labelBounds?.y ?? 0))).toBeLessThan(5);

      const storedResultPath = path.join(
        process.cwd(),
        'data',
        'workspaces',
        workspaceId,
        'results',
        path.basename(resultFiles[0])
      );
      const resultBeforeDisclosure = await fs.readFile(storedResultPath, 'utf8');
      const disclosureRequestCount = putRequestCount;
      await fs.mkdir(testInfo.outputDir, { recursive: true });
      await page.screenshot({ path: testInfo.outputPath('rubric-disclosure-normal-closed.png'), fullPage: true });

      const closedA11y = await new AxeBuilder({ page })
        .include('details')
        .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
        .analyze();
      expect(closedA11y.violations).toEqual([]);
      await firstSummary.click();
      await expect(firstDetails.locator('ul')).toBeVisible();
      await expect(firstDetails.locator('li')).toHaveCount(2);
      await expect(firstDetails).toContainText('Example 1 with & escaped text');
      await page.screenshot({ path: testInfo.outputPath('rubric-disclosure-normal-open.png'), fullPage: true });

      await secondSummary.click();
      await expect(secondDetails.locator('ul')).toBeVisible();
      await expect(firstDetails.locator('ul')).toBeVisible();
      await firstSummary.click();
      await expect(firstDetails.locator('ul')).toBeHidden();
      await expect(secondDetails.locator('ul')).toBeVisible();
      await secondSummary.click();
      await expect(secondDetails.locator('ul')).toBeHidden();

      await page.setViewportSize({ width: 390, height: 844 });
      await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
      const narrowLabel = candidateCriterionOne.getByText('[10] Criterion 1: explains an important part of the answer', { exact: true });
      expect(await firstDetails.evaluate((element) => getComputedStyle(element).display)).toBe('inline');
      expect(await narrowLabel.evaluate((element) => element.getClientRects().length)).toBeGreaterThan(1);
      await page.screenshot({ path: testInfo.outputPath('rubric-disclosure-390-closed.png'), fullPage: true });
      await firstSummary.click();
      await expect(firstDetails.locator('ul')).toBeVisible();
      await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
      const openA11y = await new AxeBuilder({ page })
        .include('details')
        .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
        .analyze();
      expect(openA11y.violations).toEqual([]);
      await page.screenshot({ path: testInfo.outputPath('rubric-disclosure-390-open.png'), fullPage: true });
      await firstSummary.click();
      await expect(firstDetails.locator('ul')).toBeHidden();
      expect(putRequestCount).toBe(disclosureRequestCount);
      expect(await fs.readFile(storedResultPath, 'utf8')).toBe(resultBeforeDisclosure);
      await page.setViewportSize({ width: 1280, height: 800 });

      await page.getByRole('button', { name: '設問ごと' }).click();

      const keyboardCriterion = page.getByTestId('rubric-descriptive').filter({ hasText: 'Criterion 1:' });
      const positiveButton = keyboardCriterion.getByRole('button', { name: '〇' });
      const negativeButton = keyboardCriterion.getByRole('button', { name: '×' });
      const keyboardSummary = keyboardCriterion.locator('summary');
      const itemXmlBeforeDisclosure = await fs.readFile(storedResultPath, 'utf8');
      const itemViewRequestCount = putRequestCount;
      await expect(keyboardCriterion.locator('details')).toHaveCount(1);
      await expect(keyboardCriterion.locator('details')).not.toHaveAttribute('open');
      await negativeButton.focus();
      await page.keyboard.press('Tab');
      await expect(keyboardSummary).toBeFocused();
      expect(await keyboardSummary.evaluate((element) => element.matches(':focus-visible') && Number.parseFloat(getComputedStyle(element).outlineWidth) > 0)).toBe(true);
      await page.keyboard.press('Enter');
      await expect(keyboardCriterion.locator('ul')).toBeVisible();
      await page.keyboard.press('Enter');
      await expect(keyboardCriterion.locator('ul')).toBeHidden();
      await page.keyboard.press('Space');
      await expect(keyboardCriterion.locator('ul')).toBeVisible();
      await page.keyboard.press('Space');
      await expect(keyboardCriterion.locator('ul')).toBeHidden();
      expect(putRequestCount).toBe(itemViewRequestCount);
      expect(await fs.readFile(storedResultPath, 'utf8')).toBe(itemXmlBeforeDisclosure);
      await positiveButton.focus();
      await expect(positiveButton).toBeFocused();
      const keyboardSave = page.waitForResponse((response) =>
        response.request().method() === 'PUT' && response.url().includes(`/api/workspaces/${workspaceId}/results`)
      );
      await page.keyboard.press('Enter');
      expect((await keyboardSave).status()).toBe(200);
      await page.getByRole('button', { name: '受講者ごと' }).click();
      await expect(page.getByText('合計: 80 / 80')).toBeVisible();
      await fs.mkdir(testInfo.outputDir, { recursive: true });
      const normalScreenshot = await page.screenshot({
        path: testInfo.outputPath('score-cap-normal.png'),
        fullPage: true,
      });
      await testInfo.attach('score-cap-normal.png', { body: normalScreenshot, contentType: 'image/png' });

      await page.setViewportSize({ width: 390, height: 844 });
      await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
      const narrowScreenshot = await page.screenshot({
        path: testInfo.outputPath('score-cap-narrow.png'),
        fullPage: true,
      });
      await testInfo.attach('score-cap-narrow.png', { body: narrowScreenshot, contentType: 'image/png' });
      await page.setViewportSize({ width: 1280, height: 800 });

      await expect(page.getByText('合計: 80 / 80')).toBeVisible();
      await page.getByRole('button', { name: '次 →' }).click();
      await expect(page.getByText('合計: 20 / 80')).toBeVisible();
      await page.getByRole('button', { name: '← 前' }).click();
      await expect(page.getByText('合計: 80 / 80')).toBeVisible();
      await page.getByRole('button', { name: '設問ごと' }).click();

      const saveCriterion = async (index: number, value: 'true' | 'false') => {
        const control = page.getByTestId('rubric-descriptive').filter({ hasText: `Criterion ${index}:` });
        const button = control.getByRole('button', { name: value === 'true' ? '〇' : '×' });
        const responsePromise = page.waitForResponse((response) =>
          response.request().method() === 'PUT' && response.url().includes(`/api/workspaces/${workspaceId}/results`)
        );
        await button.click();
        const response = await responsePromise;
        expect(response.status()).toBe(200);
        return (await response.json()) as { testScore: number | null };
      };

      expect((await saveCriterion(1, 'false')).testScore).toBe(80);
      expect((await saveCriterion(2, 'false')).testScore).toBe(80);
      expect((await saveCriterion(3, 'false')).testScore).toBe(70);
      await expect(page.getByText('得点: 70 / 120')).toBeVisible();

      expect((await saveCriterion(1, 'true')).testScore).toBe(80);
      expect((await saveCriterion(2, 'true')).testScore).toBe(80);
      expect((await saveCriterion(3, 'true')).testScore).toBe(80);
      const savedXml = await fs.readFile(path.join(process.cwd(), 'data', 'workspaces', workspaceId, 'results', path.basename(resultFiles[0])), 'utf8');
      expect(getWholeScore(savedXml)).toBe(80);
      expect(getItemScore(savedXml)).toBe(100);
      expect(Array.from(savedXml.matchAll(/identifier="RUBRIC_\d+_MET"/g))).toHaveLength(12);

      await page.getByRole('button', { name: '受講者ごと' }).click();
      await expect(page.getByText('合計: 80 / 80')).toBeVisible();
      await page.getByRole('button', { name: '設問ごと' }).click();

      const beforeFailedPut = await fs.readFile(
        path.join(process.cwd(), 'data', 'workspaces', workspaceId, 'results', path.basename(resultFiles[0])),
        'utf8'
      );
      await page.route('**/api/workspaces/*/results', (route) =>
        route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ error: 'forced cap failure' }) })
      );
      const firstCriterion = page.getByTestId('rubric-descriptive').filter({ hasText: 'Criterion 1:' });
      await firstCriterion.getByRole('button', { name: '×' }).click();
      await expect(page.getByText('forced cap failure', { exact: true })).toBeVisible();
      await expect(page.getByText('得点: 100 / 120')).toBeVisible();
      expect(await fs.readFile(
        path.join(process.cwd(), 'data', 'workspaces', workspaceId, 'results', path.basename(resultFiles[0])),
        'utf8'
      )).toBe(beforeFailedPut);
      await page.unroute('**/api/workspaces/*/results');
      await page.getByRole('button', { name: '受講者ごと' }).click();
      await expect(page.getByText('合計: 80 / 80')).toBeVisible();
      await page.getByRole('button', { name: '設問ごと' }).click();

      const comment = page.getByLabel('コメント');
      await comment.fill('A comment-only save should keep the capped total.');
      await comment.blur();
      await expect(page.getByTestId(/save-status-.*-comment/)).toContainText('保存しました');
      const commentSavedXml = await fs.readFile(path.join(process.cwd(), 'data', 'workspaces', workspaceId, 'results', path.basename(resultFiles[0])), 'utf8');
      expect(getWholeScore(commentSavedXml)).toBe(80);
      expect(getItemScore(commentSavedXml)).toBe(100);
      await page.getByRole('button', { name: '受講者ごと' }).click();
      await page.reload();
      await expect(page.getByText('合計: 80 / 80')).toBeVisible();
      const reloadedCriterion = page.getByTestId('rubric-descriptive').filter({ hasText: 'Criterion 1:' });
      await expect(reloadedCriterion.locator('details')).toHaveCount(1);
      await expect(reloadedCriterion.locator('details')).not.toHaveAttribute('open');
    });
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});

test('rejects invalid caps during import, load, and PUT without changing result XML', async ({ page }) => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'qti-invalid-cap-e2e-'));
  const assessmentDir = path.join(root, 'assessment');
  const resultsDir = path.join(root, 'results');
  await fs.mkdir(assessmentDir, { recursive: true });
  await fs.mkdir(resultsDir, { recursive: true });
  const assessmentPath = path.join(assessmentDir, 'assessment-test.qti.xml');
  const resultFile = path.join(resultsDir, 'assessmentResult-invalid.xml');
  await fs.writeFile(assessmentPath, renderAssessment('0'));
  await fs.writeFile(path.join(assessmentDir, 'item-1.qti.xml'), renderItem());
  await fs.writeFile(resultFile, renderResult('Candidate Invalid', 100, 10));

  try {
    await page.goto('/workspace/new');
    await page.getByLabel('ワークスペース名 *').fill('E2E Invalid Cap Import');
    await page.locator('input[type="file"]').nth(0).setInputFiles(assessmentDir);
    await page.locator('input[type="file"]').nth(1).setInputFiles(resultFile);
    const importResponse = page.waitForResponse((response) =>
      response.request().method() === 'POST' && response.url().includes('/api/workspaces')
    );
    await page.getByRole('button', { name: 'ワークスペースを作成' }).click();
    const response = await importResponse;
    expect(response.status()).toBe(400);
    expect(await response.text()).toContain('SCORE_CAP');
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }

  const validRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'qti-invalid-cap-load-e2e-'));
  const validAssessmentDir = path.join(validRoot, 'assessment');
  const validResultsDir = path.join(validRoot, 'results');
  await fs.mkdir(validAssessmentDir, { recursive: true });
  await fs.mkdir(validResultsDir, { recursive: true });
  const validResultFile = path.join(validResultsDir, 'assessmentResult-valid.xml');
  await fs.writeFile(path.join(validAssessmentDir, 'assessment-test.qti.xml'), renderAssessment());
  await fs.writeFile(path.join(validAssessmentDir, 'item-1.qti.xml'), renderItem());
  await fs.writeFile(validResultFile, renderResult('Candidate Valid', 100, 10));

  try {
    await withWorkspaceFromPaths(page, 'E2E Invalid Cap Load and PUT', validAssessmentDir, [validResultFile], async (workspaceId) => {
      const storedResultPath = path.join(
        process.cwd(),
        'data',
        'workspaces',
        workspaceId,
        'results',
        path.basename(validResultFile)
      );
      const originalResultXml = await fs.readFile(storedResultPath, 'utf8');
      await fs.writeFile(
        path.join(process.cwd(), 'data', 'workspaces', workspaceId, 'assessment', 'assessment-test.qti.xml'),
        renderAssessment('0')
      );

      await page.goto(`/workspace/${workspaceId}`);
      await expect(page.getByText(/SCORE_CAP/)).toBeVisible();
      const putResponse = await page.evaluate(async ({ id, file }) => {
        const response = await fetch(`/api/workspaces/${id}/results`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ resultFile: file, items: [{ identifier: 'item-1', criteria: [{ met: true }] }] }),
        });
        return { status: response.status, body: await response.text() };
      }, { id: workspaceId, file: path.basename(validResultFile) });
      expect(putResponse.status).toBe(500);
      expect(await fs.readFile(storedResultPath, 'utf8')).toBe(originalResultXml);
    });
  } finally {
    await fs.rm(validRoot, { recursive: true, force: true });
  }
});

test('keeps the legacy uncapped total when SCORE_CAP is absent', async ({ page }) => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'qti-no-cap-e2e-'));
  const assessmentDir = path.join(root, 'assessment');
  const resultsDir = path.join(root, 'results');
  await fs.mkdir(assessmentDir, { recursive: true });
  await fs.mkdir(resultsDir, { recursive: true });
  const resultFile = path.join(resultsDir, 'assessmentResult-no-cap.xml');
  await fs.writeFile(path.join(assessmentDir, 'assessment-test.qti.xml'), renderAssessment(null));
  await fs.writeFile(path.join(assessmentDir, 'item-1.qti.xml'), renderItem());
  await fs.writeFile(resultFile, renderResult('Candidate No Cap', 120, 12));

  try {
    await withWorkspaceFromPaths(page, 'E2E No Score Cap', assessmentDir, [resultFile], async (workspaceId) => {
      await page.goto(`/workspace/${workspaceId}`);
      await expect(page.getByText('得点: 120 / 120')).toBeVisible();
      await page.getByRole('button', { name: '受講者ごと' }).click();
      await expect(page.getByText('合計: 120 / 120')).toBeVisible();
    });
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});

test('recomputes a capped multi-item total when the API updates only one item', async ({ page }) => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'qti-score-cap-multi-item-e2e-'));
  const assessmentDir = path.join(root, 'assessment');
  const resultsDir = path.join(root, 'results');
  await fs.mkdir(assessmentDir, { recursive: true });
  await fs.mkdir(resultsDir, { recursive: true });
  const resultFile = path.join(resultsDir, 'assessmentResult-multi-item.xml');
  const secondItemResult = `  <itemResult identifier="item-2" sequenceIndex="2" datestamp="2026-01-01T10:10:00+09:00" sessionStatus="final">
    <responseVariable identifier="RESPONSE" cardinality="single" baseType="string"><candidateResponse><value>Second answer</value></candidateResponse></responseVariable>
    <outcomeVariable identifier="SCORE" baseType="float"><value>70</value></outcomeVariable>
${Array.from({ length: 12 }, (_, index) => `    <outcomeVariable identifier="RUBRIC_${index + 1}_MET" baseType="boolean"><value>${index < 7}</value></outcomeVariable>`).join('\n')}
  </itemResult>`;
  const initialResult = renderResult('Candidate Multi Item', 120, 5).replace(
    '</assessmentResult>',
    `${secondItemResult}\n</assessmentResult>`
  );
  await fs.writeFile(path.join(assessmentDir, 'assessment-test.qti.xml'), renderAssessment('80', ['item-1', 'item-2']));
  await fs.writeFile(path.join(assessmentDir, 'item-1.qti.xml'), renderItem('item-1'));
  await fs.writeFile(path.join(assessmentDir, 'item-2.qti.xml'), renderItem('item-2'));
  await fs.writeFile(resultFile, initialResult);

  try {
    await withWorkspaceFromPaths(page, 'E2E Multi Item Score Cap', assessmentDir, [resultFile], async (workspaceId) => {
      await page.goto(`/workspace/${workspaceId}`);
      await expect(page.getByText('得点: 50 / 120')).toBeVisible();
      await page.getByRole('button', { name: '受講者ごと' }).click();
      await expect(page.getByText('合計: 80 / 80')).toBeVisible();

      const response = await page.request.put(`/api/workspaces/${workspaceId}/results`, {
        data: {
          resultFile: path.basename(resultFile),
          items: [{ identifier: 'item-1', criteria: Array.from({ length: 12 }, () => ({ met: false })) }],
        },
      });
      expect(response.status()).toBe(200);
      expect((await response.json()).testScore).toBe(70);

      await page.reload();
      await page.getByRole('button', { name: '設問ごと' }).click();
      await expect(page.getByText('得点: 0 / 120')).toBeVisible();
      await page.getByRole('button', { name: '次 →' }).click();
      await expect(page.getByText('得点: 70 / 120')).toBeVisible();
      await page.getByRole('button', { name: '受講者ごと' }).click();
      await expect(page.getByText('合計: 70 / 80')).toBeVisible();
      const savedXml = await fs.readFile(
        path.join(process.cwd(), 'data', 'workspaces', workspaceId, 'results', path.basename(resultFile)),
        'utf8'
      );
      expect(getWholeScore(savedXml)).toBe(70);
      expect(savedXml).toMatch(/<itemResult[^>]*identifier="item-1"[\s\S]*?<outcomeVariable[^>]*identifier="SCORE"[^>]*>[\s\S]*?<value>0<\/value>/);
      expect(savedXml).toMatch(/<itemResult[^>]*identifier="item-2"[\s\S]*?<outcomeVariable[^>]*identifier="SCORE"[^>]*>[\s\S]*?<value>70<\/value>/);
      expect(Array.from(savedXml.matchAll(/identifier="RUBRIC_\d+_MET"/g))).toHaveLength(24);
    });
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});
