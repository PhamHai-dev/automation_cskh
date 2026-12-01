const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const assert = require('node:assert/strict');
const ts = require('typescript');
const React = require('react');
const { renderToStaticMarkup } = require('react-dom/server');
// Compile TSX in-memory: no additional test framework or generated project files.
require.extensions['.tsx'] = (module, filename) => {
  const output = ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
    compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, esModuleInterop: true },
  });
  module._compile(output.outputText, filename);
};
require.extensions['.ts'] = require.extensions['.tsx'];
require.extensions['.css'] = () => {};
const { DataGroups, DataFilters, DataRowMenu } = require('../src/features/imports/components/DataManagementControls.tsx');
const { getSyncSourceTabs, isAutomaticSyncSource } = require('../src/features/imports/utils/sync-source-tabs.ts');
const source = name => fs.readFileSync(path.join(__dirname, '../src/features/imports/components', name), 'utf8');

test('group selector exposes selected state, counts, tones and all groups', () => {
  const html = renderToStaticMarkup(React.createElement(DataGroups, { label: 'Groups', value: 'ALL', onChange() {}, items: [{ value: 'ALL', label: 'All sources', count: 24, tone: 'all' }, { value: 'REPORT', label: 'Reports', count: 4, tone: 'report' }] }));
  assert.match(html, /aria-pressed="true"/);
  assert.match(html, /aria-pressed="false"/);
  assert.match(html, /data-tone="report"/);
  assert.match(html, /24/);
  assert.match(html, /Reports/);
});
test('secondary filters remain mounted but hidden until expanded', () => {
  const html = renderToStaticMarkup(React.createElement(DataFilters, { search: '', onSearch() {}, placeholder: 'Search', program: 'KAIWA', onProgram() {}, status: 'ALL', onStatus() {}, activeCount: 2, onReset() {}, children: React.createElement('select', { 'aria-label': 'Source type' }) }));
  const programs = html.match(/<select[^>]*aria-label="Chương trình"[^]*?<\/select>/)[0];
  assert.match(programs, /value="KAIWA" selected=""/);
  assert.match(programs, /value="JLPT"/);
  assert.doesNotMatch(programs, /value="ALL"/);
  assert.match(html, /aria-expanded="false"/);
  assert.match(html, /class="hidden"/);
  assert.match(html, /Source type/);
  assert.match(html, /\(2\)/);
});
test('closed row menu is accessible and does not expose destructive actions', () => {
  const html = renderToStaticMarkup(React.createElement(DataRowMenu, { label: 'Source A', actions: [{ label: 'Delete', danger: true, onClick() {} }] }));
  assert.match(html, /aria-haspopup="menu"/);
  assert.match(html, /aria-expanded="false"/);
  assert.doesNotMatch(html, />Delete</);
});
test('sync keeps preview route, system protection, file replacement and mapping', () => {
  const code = source('GoogleSheetSyncPanel.tsx');
  for (const token of ['/data-sync/preview/', '!isSystemMaster', 'handleTriggerInlineFileUpload(cfg.code)', 'handleSaveCvhtMapping(cfg.code)', 'renderFilterSummaryCell(cfg)']) assert.ok(code.includes(token), token);
  assert.match(code, /<th\b[^>]*>Kết nối<\/th><th\b[^>]*>Phạm vi<\/th>/);
});

test('source tabs include the default and custom JLPT settings tab', () => {
  const config = { flowType: 'STUDENT_MASTER', programType: 'JLPT' };
  assert.deepEqual(getSyncSourceTabs(config), ['Data JLPT_Inhouse', 'Setting']);
  assert.deepEqual(getSyncSourceTabs({ ...config, sheetName: 'Hồ sơ', settingSheetName: 'Khóa học' }), ['Hồ sơ', 'Khóa học']);
});

test('source tabs follow the selected flow and use the year for the multi-tab JLPT workbook', () => {
  const getTabs = (flowType, programType, config) => getSyncSourceTabs({ flowType, programType, ...config });
  assert.deepEqual(getTabs('STUDENT_MASTER', 'KAIWA', { sheetName: '1.Chăm sóc' }), ['1.Chăm sóc']);
  assert.deepEqual(getTabs('JLPT_CARE', 'JLPT'), ['Data JLPT_Inhouse']);
  assert.deepEqual(getTabs('CSKH_ATTENDANCE', 'JLPT'), ['Chấm buổi']);
  assert.deepEqual(getTabs('CSKH_ATTENDANCE', 'KAIWA'), ['3.Chấm buổi']);
  assert.deepEqual(getTabs('STUDY_REPORT', 'JLPT'), ['Chuyên cần HV']);
  assert.deepEqual(getTabs('STUDY_REPORT', 'KAIWA', { sheetName: 'Báo cáo lớp' }), ['Báo cáo lớp']);
  assert.deepEqual(getTabs('TEACHER_ATTENDANCE', 'KAIWA', { sheetName: 'Lịch Kaiwa' }), ['Lịch Kaiwa', 'Info hoặc Infoー情報']);
  assert.deepEqual(getTabs('TEACHER_ATTENDANCE', 'JLPT'), []);
  assert.deepEqual(getTabs('JLPT_LEARNING_LOG', 'JLPT', { sheetName: 'NKHT N4', syncYear: 2027 }), [
    'NKHT N2', 'NKHT N3', 'NKHT N4', 'NKHT N5', 'Info', '2027 スケジュール',
  ]);
});

test('auto sync controls belong to the two student master sources', () => {
  const jlpt = { code: 'JLPT', flowType: 'STUDENT_MASTER', programType: 'JLPT', sheetName: 'Data JLPT_Inhouse' };
  const kaiwa = { code: 'KAIWA', flowType: 'STUDENT_MASTER', programType: 'KAIWA', sheetName: 'Tổng' };
  assert.equal(isAutomaticSyncSource(jlpt), true);
  assert.equal(isAutomaticSyncSource(kaiwa), true);
  assert.equal(isAutomaticSyncSource({ ...kaiwa, sheetName: '1.Chăm sóc' }), false);
  assert.equal(isAutomaticSyncSource({ ...jlpt, code: 'JLPT_CARE', flowType: 'JLPT_CARE' }), false);
  assert.equal(isAutomaticSyncSource({ ...jlpt, code: 'CUSTOM_SOURCE' }), false);
  assert.equal(isAutomaticSyncSource({ ...jlpt, flowType: 'JLPT_LEARNING_LOG' }), false);
});
test('backup retains batch scope, per-row run, download and protected deletion', () => {
  const code = source('CsSheetBackupPanel.tsx');
  for (const token of ['handleRunBatchOrAll', 'handleRunOne(cfg)', 'handleDownloadExcel(cfg)', 'canManage && !isAdminSystem', 'cfg.backup_year']) assert.ok(code.includes(token), token);
  assert.match(code, /<th\b[^>]*>Nơi lưu<\/th><th\b[^>]*>Phạm vi<\/th>/);
});
test('both forms keep save handlers and advanced controls inside native details', () => {
  for (const file of ['SyncConfigModal.tsx', 'BackupConfigModal.tsx']) {
    const code = source(file);
    assert.match(code, /footer=\{/);
    assert.match(code, /onClick=\{handleSubmit\}/);
    assert.match(code, /<details className="data-advanced">/);
  }
});

test('sync content does not duplicate the sidebar navigation tabs', () => {
  const code = source('GoogleSheetSyncPanel.tsx');
  assert.doesNotMatch(code, /Danh sách nguồn đồng bộ \(\{configs\.length\}\)/);
  assert.doesNotMatch(code, /<span>Lịch sử đồng bộ<\/span>/);
  assert.doesNotMatch(code, /<span>Ánh xạ CSKH &amp; Kết nối<\/span>/);
});

test('both data pages expose premium KPI cards and flow-colored rows', () => {
  const sync = source('GoogleSheetSyncPanel.tsx');
  const backup = source('CsSheetBackupPanel.tsx');
  for (const code of [sync, backup]) {
    for (const token of ['data-summary-card is-total', 'data-summary-card is-auto', 'data-summary-card is-success', 'data-summary-card is-warning', 'data-flow=']) assert.ok(code.includes(token), token);
  }
});

test('data source tables are flat columns without per-row dropdown details', () => {
  const sync = source('GoogleSheetSyncPanel.tsx');
  const backup = source('CsSheetBackupPanel.tsx');
  for (const code of [sync, backup]) {
    assert.doesNotMatch(code, /expandedRows|data-row-details|data-expand/);
    assert.match(code, /data-auto-switch/);
    assert.match(code, /<th\b[^>]*>Phạm vi<\/th>/);
  }
});
