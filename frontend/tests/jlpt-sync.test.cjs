const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const read = name => fs.readFileSync(path.join(__dirname, '../src/features/imports', name), 'utf8');
test('preview never fabricates data or falls back to unselected direct sync', () => {
  const source = read('pages/SyncPreviewPage.tsx');
  assert.doesNotMatch(source, /buildFallbackPreview|runSheetSync\(|Date\.now\(/);
  for (const token of ['selectedItemKeys: Array.from(selectedKeys)', 'sync-preview-retry', 'item.defaultSelected', 'isSyncPreviewSelectable', 'statusCounts.PENDING_REVIEW']) assert.ok(source.includes(token), token);
});
test('history never fabricates a run or local rollback success', () => {
  const source = read('pages/SyncHistoryDetailPage.tsx');
  assert.doesNotMatch(source, /buildFallbackHistoryDetail|applyLocalRollbackState|codeHint/);
  for (const token of ['sync-history-retry', 'review_token: task.review_token', 'normalization-rejection-reason', 'rejectionReason.trim()', 'task.raw_payload.session_number', "detail.run.flowType === 'JLPT_LEARNING_LOG'"]) assert.ok(source.includes(token), token);
});
test('approval task retrieval handles all pages and propagates errors', () => {
  const source = read('api/imports.api.ts');
  const block = source.slice(source.indexOf('getJlptNormalizationTasks:'), source.indexOf('resolveJlptNormalizationTask:'));
  assert.match(block, /while \(page <= totalPages\)/);
  assert.doesNotMatch(block, /catch/);
});

test('JLPT review history identifies 0.5X and X with notes separately', () => {
  const source = read('pages/SyncHistoryDetailPage.tsx');
  assert.match(source, /raw_attendance.*0\.5X · Chờ duyệt.*X có ghi chú · Chờ duyệt/);
  assert.match(source, /raw_payload\.raw_note \?\? task\.source_note/);
});

test('history distinguishes skipped from applied and renders audit explanations', () => {
  const source = read('pages/SyncHistoryDetailPage.tsx');
  assert.ok(source.includes("item.status === 'SKIPPED'"));
  assert.ok(source.includes("item.status === 'APPLIED'"));
  assert.ok(source.includes('item.summaryText'));
  assert.ok(source.includes("i.status === 'APPLIED' || i.status === 'CONFLICT_MODIFIED'"));
  assert.ok(source.includes('disabled={!rollbackableIds.includes(item.id)}'));
});

test('partial NKHT preview blocks only explicit structural errors, never selects invalid items', () => {
  const source = read('pages/SyncPreviewPage.tsx');
  assert.ok(source.includes('item.sourceContext?.blocking === true'));
  assert.ok(source.includes('disabled={selectedKeys.size === 0 || hasBlockingSourceError}'));
  assert.doesNotMatch(source, /disabled=\{selectedKeys.size === 0 \|\| \(flowType === 'JLPT_LEARNING_LOG' && sum.invalidCount > 0\)/);
});
