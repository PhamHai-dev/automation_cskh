
// Static UI guard regressions; API/service behavior is covered by backend mock tests.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const read = name => fs.readFileSync(`src/features/imports/${name}`, 'utf8');
test('NKHT backup always opens preview, never runs directly from row', () => {
  const code = read('components/CsSheetBackupPanel.tsx');
  assert.match(code, /cfg\.program_type === 'TEACHER_JLPT'.*setJlptPreviewConfig/);
  assert.match(code, /targets\.some\(c => c\.program_type === 'TEACHER_JLPT'\)/);
});
test('NKHT modal uses real errors, before-after ranges and bound token', () => {
  const code = read('components/JlptBackupPreviewModal.tsx');
  assert.match(code, /preview_token: preview\.preview_token/); assert.match(code, /setPreview\(null\)/);
  assert.match(code, /preview\.ranges\.map/); assert.match(code, /preview\.pending_count/);
  assert.match(code, /approve_auto_ranges: approveAuto/); assert.match(code, /role="alert"/);
  assert.doesNotMatch(code, /Math\.random|mockPreview|fallbackPreview/);
});
test('NKHT config is explicit and requires separate target/year', () => {
  const code = read('components/BackupConfigModal.tsx');
  assert.match(code, /value: 'TEACHER_JLPT'/); assert.match(code, /!targetUrl\.trim\(\) \|\| !backupYear/);
});
test('NKHT modal keeps canonical backend reconciliation messages in every request failure', () => {
  const code = read('components/JlptBackupPreviewModal.tsx');
  assert.equal((code.match(/e\?\.response\?\.data\?\.message/g) || []).length, 3);
  assert.match(code, /catch \(e: any\) \{ setPreview\(null\); setError/);
});
