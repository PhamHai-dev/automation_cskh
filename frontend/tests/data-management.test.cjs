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
const { SyncPreviewTable, isSyncPreviewSelectable } = require('../src/features/imports/components/SyncPreviewTable.tsx');
const { getSyncFlowTypeForCategory, getSyncSourceCategory, getSyncSourceTabs, isAutomaticSyncSource, SYNC_SOURCE_CATEGORY_LABELS } = require('../src/features/imports/utils/sync-source-tabs.ts');
const source = name => fs.readFileSync(path.join(__dirname, '../src/features/imports/components', name), 'utf8');

test('sync preview renders Sheet, current Web and planned Web values in distinct cells', () => {
  const item = {
    itemKey: 'reading-mark', fullName: 'Học viên thử', externalId: 'HV01', classCode: 'N4', rowNumber: 2,
    classification: 'CONFLICT', previewStatus: 'PENDING_REVIEW', selectable: true,
    sourceContext: { sheet: 'NKHT N4', column: 28, value_row: 2, source_note: 'Nghỉ có ghi chú', date: '2026-10-13', start_time: '18:30' },
    fieldDiffs: [{ field: 'teacher_status', fieldLabel: 'Điểm danh', sourceValue: 'X', before: 'ATTENDED', after: 'ATTENDED' }],
    warnings: [], errors: [],
  };
  const html = renderToStaticMarkup(React.createElement(SyncPreviewTable, {
    items: [item], selectedKeys: new Set(), onToggle() {}, onToggleAll() {}, allSelected: false, hasSelectableItems: true,
  }));
  assert.match(html, /Giá trị trên Sheet<\/th>.*Web hiện tại<\/th>.*Ghi vào Web<\/th>/);
  assert.match(html, /NKHT N4 · AB2/);
  assert.match(html, />X<\/td><td[^>]*>1<\/td><td[^>]*>Giữ nguyên<\/td>/);
  assert.match(html, /Chờ duyệt/);
  assert.equal(isSyncPreviewSelectable(item), true);
  assert.equal(isSyncPreviewSelectable({ ...item, classification: 'UNCHANGED' }), false);
  assert.equal(isSyncPreviewSelectable({ ...item, selectable: false }), false);
});

test('each profile preview field shows its own Sheet heading next to the Web label', () => {
  const source = (address, header) => ({ sheet: 'Data JLPT_Inhouse', address, header });
  const item = {
    itemKey: 'JLPT:1', fullName: 'Học viên thử', rowNumber: 3, classification: 'UPDATE',
    fieldDiffs: [
      { field: 'package_code', fieldLabel: 'Gói học', sourceCell: source('J3', 'Gói SP'), before: null, after: 'N4CB' },
      { field: 'active_state', fieldLabel: 'Trạng thái', sourceCell: source('O3', 'Tình trạng'), sourceValue: 'Deative', before: 'Active', after: 'Deactive' },
    ],
    warnings: [], errors: [],
  };
  const html = renderToStaticMarkup(React.createElement(SyncPreviewTable, {
    items: [item], selectedKeys: new Set(), onToggle() {}, onToggleAll() {}, allSelected: false, hasSelectableItems: true,
  }));
  assert.match(html, /Data JLPT_Inhouse · J3<\/div>.*?Gói SP<\/div><\/td><td[^>]*>Gói học<\/td>/);
  assert.match(html, /Data JLPT_Inhouse · O3<\/div>.*?Tình trạng<\/div><\/td><td[^>]*>Trạng thái<\/td>/);
  assert.match(html, />Deative<\/td><td[^>]*>Active<\/td><td[^>]*>Deactive<\/td>/);
});

test('group selector exposes selected state, counts, tones and all groups', () => {
  const html = renderToStaticMarkup(React.createElement(DataGroups, { label: 'Groups', value: 'ALL', onChange() {}, items: [{ value: 'ALL', label: 'All sources', count: 24, tone: 'all' }, { value: 'REPORT', label: 'Reports', count: 4, tone: 'report' }] }));
  assert.match(html, /aria-pressed="true"/);
  assert.match(html, /aria-pressed="false"/);
  assert.match(html, /data-tone="report"/);
  assert.match(html, /24/);
  assert.match(html, /Reports/);
});
test('secondary filters remain mounted but hidden until expanded', () => {
  const html = renderToStaticMarkup(React.createElement(DataFilters, { search: '', onSearch() {}, placeholder: 'Search', program: 'ALL', onProgram() {}, status: 'ALL', onStatus() {}, activeCount: 2, onReset() {}, children: React.createElement('select', { 'aria-label': 'Source type' }) }));
  const programs = html.match(/<select[^>]*aria-label="Chương trình"[^]*?<\/select>/)[0];
  assert.match(programs, /value="ALL" selected=""/);
  assert.match(programs, /value="KAIWA"/);
  assert.match(programs, /value="JLPT"/);
  assert.match(html, /aria-expanded="false"/);
  assert.match(html, /class="hidden"/);
  assert.match(html, /Source type/);
  assert.match(html, /\(2\)/);
});
test('sync and backup default to all programs for configurations and history', () => {
  for (const panel of ['GoogleSheetSyncPanel.tsx', 'CsSheetBackupPanel.tsx']) {
    const code = source(panel);
    assert.match(code, /\[programFilter, setProgramFilter\] = useState<DataProgramFilter>\('ALL'\)/, panel);
    assert.match(code, /\[historyProgramFilter, setHistoryProgramFilter\] = useState<DataProgramFilter>\('ALL'\)/, panel);
    assert.match(code, /programType: historyProgramFilter === 'ALL' \? undefined : historyProgramFilter/, panel);
    assert.match(code, /value=\{historyProgramFilter\}[^]*?<option value="ALL">Tất cả chương trình<\/option>/, panel);
  }
});
test('closed row menu is accessible and does not expose destructive actions', () => {
  const html = renderToStaticMarkup(React.createElement(DataRowMenu, { label: 'Source A', actions: [{ label: 'Delete', danger: true, onClick() {} }] }));
  assert.match(html, /aria-haspopup="menu"/);
  assert.match(html, /aria-expanded="false"/);
  assert.doesNotMatch(html, />Delete</);
});
test('sync keeps preview route, system protection and file replacement', () => {
  const code = source('GoogleSheetSyncPanel.tsx');
  for (const token of ['/data-sync/preview/', '!isSystemMaster', 'handleTriggerInlineFileUpload(cfg.code)', 'renderFilterSummaryCell(cfg)']) assert.ok(code.includes(token), token);
  assert.match(code, /<th\b[^>]*>Kết nối<\/th><th\b[^>]*>Phạm vi<\/th>/);
});

test('source history lists real runs for the source before opening a run detail', () => {
  const panel = source('GoogleSheetSyncPanel.tsx');
  assert.match(panel, /label: 'Xem lịch sử',[^\n]*openSourceHistory\(cfg\.code\)/);
  assert.match(panel, /new URLSearchParams\(\{ tab: 'history', code \}\);\s*navigate\(`\/data-sync\?\$\{params\}`\)/);
  assert.match(panel, /getSheetSyncHistory\(\{\s*code: historySourceCode,/);
  assert.match(panel, /navigate\(`\/data-sync\/history\/\$\{item\.id\}/);
  assert.doesNotMatch(panel, /synthesizeSyncHistory|\/data-sync\/history\/\$\{cfg\.id\}/);
});

test('source tabs include the default and custom JLPT settings tab', () => {
  const config = { flowType: 'STUDENT_MASTER', programType: 'JLPT' };
  assert.deepEqual(getSyncSourceTabs(config), ['Data JLPT_Inhouse', 'Setting']);
  assert.deepEqual(getSyncSourceTabs({ ...config, sheetName: 'Hồ sơ', settingSheetName: 'Khóa học' }), ['Hồ sơ', 'Khóa học']);
});

test('Kaiwa and JLPT care sources use the same category for filtering and badges', () => {
  const kaiwa = { code: 'KAIWA_CARE', program_type: 'KAIWA', sheet_name: '1.Chăm sóc' };
  const jlpt = { code: 'JLPT_CARE', program_type: 'JLPT', sheet_name: 'Data JLPT_Inhouse' };
  assert.equal(getSyncSourceCategory(kaiwa, 'STUDENT_MASTER'), 'CARE');
  assert.equal(getSyncSourceCategory(jlpt, 'JLPT_CARE'), 'CARE');
  assert.equal(getSyncSourceCategory({ ...kaiwa, code: 'CUSTOM' }, 'STUDENT_MASTER'), 'CARE');
  assert.equal(getSyncSourceCategory({ ...kaiwa, code: 'KAIWA', sheet_name: 'Tổng' }, 'STUDENT_MASTER'), 'STUDENT_MASTER');
  assert.equal(getSyncSourceCategory({ ...jlpt, code: 'JLPT' }, 'STUDENT_MASTER'), 'STUDENT_MASTER');
  assert.equal(getSyncSourceCategory(kaiwa, 'STUDY_REPORT'), 'STUDY_REPORT');
  assert.equal(getSyncSourceCategory(jlpt, 'JLPT_LEARNING_LOG'), 'TEACHER_ATTENDANCE');
  const panel = source('GoogleSheetSyncPanel.tsx');
  assert.equal(SYNC_SOURCE_CATEGORY_LABELS.CARE, 'Nội dung chăm sóc');
  assert.match(panel, /CARE: \{ label: SYNC_SOURCE_CATEGORY_LABELS\.CARE/);
  assert.match(panel, /\.\.\.SOURCE_CATEGORIES\[value\]/);
  assert.match(panel, /SOURCE_CATEGORIES\[category\]\.label/);
});

test('configuration uses the source categories and maps them to each program flow', () => {
  const modal = source('SyncConfigModal.tsx');
  assert.match(modal, /SYNC_SOURCE_CATEGORY_LABELS\[opt\.value\]/);
  assert.equal(getSyncFlowTypeForCategory('STUDENT_MASTER', 'JLPT'), 'STUDENT_MASTER');
  assert.equal(getSyncFlowTypeForCategory('CARE', 'KAIWA'), 'STUDENT_MASTER');
  assert.equal(getSyncFlowTypeForCategory('CARE', 'JLPT'), 'JLPT_CARE');
  assert.equal(getSyncFlowTypeForCategory('TEACHER_ATTENDANCE', 'JLPT'), 'JLPT_LEARNING_LOG');
  assert.equal(getSyncFlowTypeForCategory('TEACHER_ATTENDANCE', 'KAIWA'), 'TEACHER_ATTENDANCE');
});

test('sync tabs hide categories without sources and reset unavailable selections', () => {
  const panel = source('GoogleSheetSyncPanel.tsx');
  assert.match(panel, /CATEGORY_FILTERS\.filter\(value => value === 'ALL' \|\| \(categoryCounts\[value\] \?\? 0\) > 0\)/);
  assert.match(panel, /visibleCategories\.includes\(categoryFilter\) \? categoryFilter : 'ALL'/);
  assert.match(panel, /value=\{activeCategory\}[^]*?items=\{visibleCategories\.map/);
  assert.match(panel, /if \(categoryFilter !== activeCategory\) setCategoryFilter\(activeCategory\)/);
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
  assert.deepEqual(getTabs('TEACHER_ATTENDANCE', 'JLPT', { syncYear: 2027 }), [
    'NKHT N2', 'NKHT N3', 'NKHT N4', 'NKHT N5', 'Info', '2027 スケジュール',
  ]);
  assert.deepEqual(getTabs('JLPT_LEARNING_LOG', 'JLPT', { sheetName: 'NKHT N4', syncYear: 2027 }), [
    'NKHT N2', 'NKHT N3', 'NKHT N4', 'NKHT N5', 'Info', '2027 スケジュール',
  ]);
});

test('automatic sync controls depend on the workbook connection for either source type', () => {
  const googleSheet = { sourceType: 'GOOGLE_SHEET', spreadsheetUrl: 'https://docs.google.com/spreadsheets/d/teacher/edit' };
  const excel = { sourceType: 'LOCAL_FILE', localFilePath: 'teacher.xlsx' };
  for (const sheetName of ['Tổng', '1.Chăm sóc', '3.Chấm buổi', 'NKHT N4']) {
    assert.equal(isAutomaticSyncSource({ ...googleSheet, sheetName }), true);
    assert.equal(isAutomaticSyncSource({ ...excel, sheetName }), true);
  }
  assert.equal(isAutomaticSyncSource({ ...googleSheet, sheetName: '' }), false);
  assert.equal(isAutomaticSyncSource({ ...excel, sheetName: '1.Chăm sóc', localFilePath: '' }), false);
  assert.equal(isAutomaticSyncSource({ ...googleSheet, sheetName: '1.Chăm sóc', spreadsheetUrl: 'not-a-link' }), false);
});

test('an active run still allows an authorized user to disable its schedule', () => {
  const panel = source('GoogleSheetSyncPanel.tsx');
  const modal = source('SyncConfigModal.tsx');
  assert.match(panel, /\(!cfg\.enabled && cfg\.last_status === 'SYNCING'\) \|\| togglingCodes\.has\(cfg\.code\)/);
  assert.match(modal, /updateSheetSyncConfig\(editingConfig\.code, \{ enabled: false \}\)/);
  assert.match(modal, /aria-checked=\{autoSwitchOn\}/);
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

test('source lists show filters and flow-colored rows without overview cards', () => {
  const sync = source('GoogleSheetSyncPanel.tsx');
  const backup = source('CsSheetBackupPanel.tsx');
  for (const code of [sync, backup]) {
    assert.doesNotMatch(code, /data-summary-card/);
    assert.match(code, /<DataGroups/);
    assert.match(code, /data-flow=/);
  }
});

test('Google Service Account moves to Admin settings and old connection pages leave navigation', () => {
  const sync = source('GoogleSheetSyncPanel.tsx');
  const backup = source('CsSheetBackupPanel.tsx');
  const admin = fs.readFileSync(path.join(__dirname, '../src/pages/admin/AdminConfigPage.tsx'), 'utf8');
  const sidebar = fs.readFileSync(path.join(__dirname, '../src/layouts/Sidebar.tsx'), 'utf8');
  const app = fs.readFileSync(path.join(__dirname, '../src/App.tsx'), 'utf8');
  for (const panel of [sync, backup]) {
    assert.doesNotMatch(panel, /(?:activeSubTab|subTab) === 'connection'/);
    assert.match(panel, /navigate\('\/settings\/config\/google-service-account'\)/);
  }
  assert.doesNotMatch(sidebar, /tab: 'connection'/);
  assert.doesNotMatch(admin, /Cấu hình sao lưu dữ liệu/);
  assert.match(admin, /<GoogleServiceAccountCard \/>/);
  assert.match(app, /allowedRoles=\{\['ADMIN'\]\}[\s\S]*?path="\/settings\/config\/google-service-account" element=\{<GoogleServiceAccountConfigPage \/>\}[\s\S]*?<\/Route>/);
  assert.match(app, /path="\/data-backup\/connection" element=\{<Navigate to="\/data-backup" replace \/>\}/);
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
