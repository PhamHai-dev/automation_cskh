const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const assert = require('node:assert/strict');
const { createRequire } = require('node:module');
const root = path.join(__dirname, '..');
const req = createRequire(path.join(root, 'package.json'));
const ts = req('typescript');
const React = req('react');
const { renderToStaticMarkup } = req('react-dom/server');
for (const extension of ['.tsx', '.ts']) {
  require.extensions[extension] = (module, filename) => {
    const source = fs.readFileSync(filename, 'utf8');
    module._compile(ts.transpileModule(source, { compilerOptions: { jsx: ts.JsxEmit.React, module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, esModuleInterop: true } }).outputText, filename);
  };
}
const source = file => fs.readFileSync(path.join(root, 'src', file), 'utf8');
const { FilterBar } = req('./src/components/common/FilterBar.tsx');
const { DEFAULT_PROGRAM_FILTER, normalizeProgramFilter } = req('./src/lib/program-filter.ts');
const { STUDENT_TAB1_COLUMNS, STUDENT_TAB2_COLUMNS, mergeVisibility } = req('./src/features/preferences/columns.ts');

test('profile and care column preferences cannot expose the other program’s fields', () => {
  const jlpt = mergeVisibility(STUDENT_TAB1_COLUMNS, { course_content: true }, 'JLPT', { level: true, course_teacher_type: true });
  assert.equal(jlpt.course_content, false);
  assert.equal(jlpt.course_teacher_type, false);
  assert.equal(jlpt.level, false);
  assert.equal(jlpt.status, true);
  assert.equal(jlpt.student_source_status, true);
  assert.equal(jlpt.package_name, true);
  assert.equal(jlpt.teacher_code, true);

  const kaiwaCare = mergeVisibility(STUDENT_TAB2_COLUMNS, { exam_status: true }, 'KAIWA', { care_session_40: true });
  const jlptCare = mergeVisibility(STUDENT_TAB2_COLUMNS, {}, 'JLPT', { care_session_3: true });
  assert.equal(kaiwaCare.exam_status, false);
  assert.equal(kaiwaCare.care_session_40, false);
  assert.equal(jlptCare.care_session_3, false);
  assert.equal(jlptCare.study_report_url, true);
  assert.equal(jlptCare.test_score_l11, true);
  assert.equal(kaiwaCare.test_score_l11, false);
});

test('the Kaiwa report cell opens before sync and can still find a report on an older enrollment', () => {
  const { findStudyReportEnrollment } = req('./src/features/students/utils/study-report-enrollment.ts');
  const latest = { id: 3, program_type: 'KAIWA', study_report_url: ' ' };
  const imported = { id: 2, program_type: 'KAIWA', program_metadata: { study_report: { exchange_with_student: 'Đã trao đổi' } } };
  const jlpt = { id: 1, program_type: 'JLPT' };
  assert.equal(findStudyReportEnrollment([latest, imported, jlpt], 'KAIWA'), imported);
  assert.equal(findStudyReportEnrollment([jlpt, latest], 'KAIWA'), latest);
  assert.equal(findStudyReportEnrollment([jlpt], 'KAIWA'), undefined);
  assert.equal(findStudyReportEnrollment([latest, imported, jlpt], 'JLPT'), jlpt);
  const linked = { ...latest, study_report_url: 'https://example.org/report' };
  assert.equal(findStudyReportEnrollment([linked, imported], 'KAIWA'), linked);
  assert.match(source('features/students/pages/StudentsPage.tsx'), /findStudyReportEnrollment\(item\.enrollments, programFilter\)[\s\S]*?enrollmentId=\$\{enr\.id\}/);
});

test('old all-program links open Kaiwa and explicit JLPT links still work', () => {
  assert.equal(DEFAULT_PROGRAM_FILTER, 'KAIWA');
  for (const value of [null, '', 'ALL', 'other', 'KAIWA']) {
    assert.equal(normalizeProgramFilter(value), 'KAIWA');
  }
  for (const value of ['JLPT', 'jlpt', ' JNPT ']) {
    assert.equal(normalizeProgramFilter(value), 'JLPT');
  }
});

test('class filter selects one program and provides no removable program chip', () => {
  const { EnrollmentFilterBar } = req('./src/features/enrollments/components/EnrollmentFilterBar.tsx');
  const { INITIAL_ENROLLMENT_FILTERS } = req('./src/features/enrollments/types/enrollmentFilter.types.ts');
  for (const programFilter of ['KAIWA', 'JLPT']) {
    const html = renderToStaticMarkup(React.createElement(EnrollmentFilterBar, {
      filters: INITIAL_ENROLLMENT_FILTERS,
      onChange() {}, onReset() {}, onProgramChange() {},
      salesList: [], packagesList: [], teachersList: [], teacherCodesList: [], classesList: [],
      programFilter,
    }));
    const programSelect = html.match(/<select[^>]*aria-label="Ngữ cảnh chương trình"[^]*?<\/select>/)[0];
    assert.equal((programSelect.match(/<option/g) || []).length, 2);
    assert.ok(programSelect.includes(`value="${programFilter}" selected=""`));
    assert.match(html, /attendance-filter-panel/);
    assert.ok(html.indexOf('aria-label="Tìm kiếm học viên"') < html.indexOf('aria-label="Ngữ cảnh chương trình"'));
    assert.ok(html.indexOf('aria-label="Lọc theo mô hình"') < html.indexOf('attendance-filter-advanced'));
    assert.doesNotMatch(html, /id="remove-filter-program"/);
    assert.match(html.match(/<button[^>]*id="learning-clear-filters"[^>]*>/)[0], /disabled=""/);
  }
});

test('learning filter always renders active row with disabled empty reset and one title', () => {
  const html = renderToStaticMarkup(React.createElement(FilterBar, { variant: 'learning', onClear() {}, viewControls: React.createElement('span', null, 'Table tools') }, React.createElement('input', { id: 'search' })));
  assert.equal((html.match(/<h2/g) || []).length, 1);
  assert.match(html, /Tìm kiếm &amp; bộ lọc/);
  assert.match(html, /data-filter-row="active"/);
  assert.match(html, /Chưa áp dụng bộ lọc/);
  assert.match(html.match(/<button[^>]*id="learning-clear-filters"[^>]*>/)[0], /disabled=""/);
  assert.ok(html.indexOf('data-filter-row="conditions"') < html.indexOf('data-filter-row="display"'));
  assert.ok(html.indexOf('data-filter-row="display"') < html.indexOf('data-filter-row="active"'));
});

test('applied conditions enable reset and omit empty message', () => {
  const html = renderToStaticMarkup(React.createElement(FilterBar, { variant: 'learning', onClear() {}, chips: [{ id: 'schedule', label: 'Lịch/ca', value: 'Ngày đang chọn', onRemove() {} }] }, 'Search'));
  assert.doesNotMatch(html, /Chưa áp dụng bộ lọc/);
  assert.match(html, /Lịch\/ca/);
  assert.doesNotMatch(html.match(/<button[^>]*id="learning-clear-filters"[^>]*>/)[0], /disabled=/);
});

test('legacy filter variants do not gain the persistent learning empty row', () => {
  const html = renderToStaticMarkup(React.createElement(FilterBar, { variant: 'toolbar' }, 'Legacy'));
  assert.doesNotMatch(html, /Chưa áp dụng bộ lọc|data-filter-row="active"/);
});

test('task filters show the total in the header and keep the display count and reset on row two', () => {
  const render = chips => renderToStaticMarkup(React.createElement(FilterBar, {
    variant: 'learning', resultSummary: '0 nhiệm vụ', activeSummary: 'Hiển thị: 0 / 0 nhiệm vụ', chips, onClear() {},
  }, React.createElement('input', { id: 'care-task-search' })));
  const active = render([{ id: 'task-status', label: 'Trạng thái', value: 'PENDING', onRemove() {} }]);
  const row = active.indexOf('data-filter-row="active"');
  assert.match(active, /role="status">0 nhiệm vụ/);
  assert.equal((active.match(/data-filter-row=/g) || []).length, 2);
  assert.ok(row > active.indexOf('id="care-task-search"'));
  assert.ok(active.indexOf('Hiển thị: 0 / 0 nhiệm vụ') > row);
  assert.ok(active.indexOf('Xóa lọc') > active.indexOf('remove-filter-task-status'));
  assert.doesNotMatch(active.match(/<button[^>]*id="learning-clear-filters"[^>]*>/)[0], /disabled=/);
  assert.match(render([]).match(/<button[^>]*id="learning-clear-filters"[^>]*>/)[0], /disabled=""/);
  assert.doesNotMatch(source('features/care/components/CareTaskList.tsx'), /Tổng số:/);
});

test('embedded inbox filters support hidden headers without a nested card shell', () => {
  const html = renderToStaticMarkup(React.createElement(FilterBar, {
    variant: 'embedded', showHeader: false, gridClassName: 'space-y-2',
  }, React.createElement('input', { id: 'embedded-inbox-search' })));
  assert.match(html, /id="embedded-inbox-search"/);
  assert.match(html, /class="space-y-2"/);
  assert.doesNotMatch(html, /<span>Bộ lọc dữ liệu<\/span>|rounded-2xl|shadow-soft|\bpt-3\b/);
  assert.doesNotMatch(html, /data-filter-row="active"/);
});

test('card filters keep their local default header and can hide it for campaigns', () => {
  const withHeader = renderToStaticMarkup(React.createElement(FilterBar, null, 'Campaign controls'));
  const withoutHeader = renderToStaticMarkup(React.createElement(FilterBar, { showHeader: false }, 'Campaign controls'));
  assert.match(withHeader, /<span>Bộ lọc dữ liệu<\/span>/);
  assert.doesNotMatch(withHeader, /uppercase/);
  assert.match(withHeader, /\bpt-3\b/);
  assert.match(withoutHeader, /rounded-2xl/);
  assert.match(withoutHeader, /Campaign controls/);
  assert.doesNotMatch(withoutHeader, /<span>Bộ lọc dữ liệu<\/span>|\bpt-3\b/);
});

test('all scoped student and report pages place existing toolbar in viewControls', () => {
  for (const file of ['features/students/pages/StudentsPage.tsx', 'features/students/pages/JlptAttendanceReportPage.tsx', 'features/attendance/pages/TeacherStudentInfoPage.tsx']) {
    const page = source(file);
    assert.match(page, /viewControls=\{<>/);
    assert.equal((page.match(/Hiển thị:/g) || []).length, 1, file);
    assert.doesNotMatch(page, /\{\/\* Table Toolbar \*\/\}/);
  }
});

test('attendance keeps labeled schedule checkboxes and omits daily teacher-match actions from row two', () => {
  const page = source('features/classes/pages/ClassesPage.tsx');
  const matrix = source('features/classes/components/AttendanceMatrix.tsx');
  assert.match(page, /id="attendance-only-scheduled" type="checkbox"/);
  assert.match(page, /Chỉ có lịch\/ca ngày đang chọn/);
  assert.match(page, /contextChips=\{contextFilterChips\}/);
  assert.doesNotMatch(page, /handleMatchTeacherForDayInClasses|tableToolsTarget|toolbarTarget/);
  assert.match(matrix, /\{!externalViewControls && tableToolbar\}/);
  assert.doesNotMatch(matrix, /createPortal/);
  // Matching selected students remains a separate table action, not the removed daily action.
  assert.match(matrix, /onClick=\{handleBulkMatchSelectedRows\}/);
});

test('display row contains exactly one set of contextual chips and no local active-row duplicate', () => {
  const bar = source('features/enrollments/components/EnrollmentFilterBar.tsx');
  assert.match(bar, /chips=\{\[\.\.\.activeChips, \.\.\.contextChips\]\}/);
  assert.match(bar, /viewControls=\{contextControls\}/);
});

test('attendance puts counts and column visibility first, and the date control last in every tab', () => {
  const page = source('features/classes/pages/ClassesPage.tsx');
  const controls = page.slice(page.indexOf('contextControls={'), page.indexOf('/* NỘI DUNG CHÍNH:'));
  assert.ok(controls.indexOf('Hiển thị:') < controls.indexOf('<ColumnVisibilityDropdown'));
  assert.ok(controls.indexOf('<ColumnVisibilityDropdown') < controls.indexOf('attendance-only-scheduled'));
  assert.ok(controls.indexOf('Đang đồng bộ...') < controls.indexOf('<AttendanceViewControls'));
  assert.match(controls, /<AttendanceViewControls[^]*\/>\s*<\/>\s*\}\s*\/>/);
  assert.match(controls, /classListAction=\{displayMode === 'classes'[^]*?onClick=\{handleToggleExpandAll\}/);
  assert.doesNotMatch(page.slice(page.indexOf('/* NỘI DUNG CHÍNH:')), /onClick=\{handleToggleExpandAll\}/);
  const { AttendanceViewControls } = req('./src/features/classes/components/AttendanceViewControls.tsx');
  for (const activeTab of ['quick', 'detailed', 'stats']) {
    const html = renderToStaticMarkup(React.createElement(AttendanceViewControls, {
      activeTab, selectedDate: '2026-11-25', onDateChange() {},
      periodDate: new Date(2026, 10, 25), onPeriodChange() {},
      periodMode: 'month', onPeriodModeChange() {},
      classListAction: React.createElement('button', { id: 'expand-class-list' }, 'Mở rộng tất cả lớp'),
    }));
    assert.equal((html.match(/data-display-control="date"/g) || []).length, 1);
    assert.match(html, /class="learning-filter-date /);
    assert.ok(html.indexOf('expand-class-list') < html.indexOf('data-display-control="date"'));
    if (activeTab === 'detailed') {
      assert.ok(html.indexOf('attendance-period-mode-month') < html.indexOf('data-display-control="date"'));
      assert.doesNotMatch(html, /attendance-history-view|Nhật ký buổi học/);
    }
  }
});

test('student table column controls stay beside counts before loading and legends', () => {
  const students = source('features/students/pages/StudentsPage.tsx');
  const studentTools = students.slice(students.indexOf('viewControls={<>'), students.indexOf('variant="learning"'));
  assert.ok(studentTools.indexOf('Hiển thị:') < studentTools.indexOf('<ColumnVisibilityDropdown'));
  assert.ok(studentTools.indexOf('<ColumnVisibilityDropdown') < studentTools.indexOf('{isFetching'));
  const teacher = source('features/attendance/pages/TeacherStudentInfoPage.tsx');
  const teacherTools = teacher.slice(teacher.indexOf('viewControls={<>'), teacher.indexOf('variant="learning"'));
  assert.ok(teacherTools.indexOf('Hiển thị:') < teacherTools.indexOf('Cột hiển thị:'));
  assert.ok(teacherTools.indexOf('Cột hiển thị:') < teacherTools.indexOf('Đã điểm danh Có mặt'));
});

test('filter rows distribute compact fields and give the search control a wider basis', () => {
  const css = source('styles/globals.css');
  assert.match(css, /\.learning-filter-row\[data-filter-row="conditions"\]\s*\{\s*justify-content: space-between;/);
  assert.match(css, /\.filter-bar-fields\s*\{[^}]*justify-content: space-between;/);
  assert.match(css, /\.learning-filter-row\[data-filter-row="conditions"\] > \.learning-filter-search\s*\{\s*flex: 1 1 28rem;\s*max-width: min\(100%, max\(28rem, 55%\)\);/);
  assert.equal((css.match(/\.learning-filter-row\[data-filter-row="conditions"\] > :where\(:not\(button\):not\(\[role="presentation"\]\)\)/g) || []).length, 2);
  assert.match(css, /\.filter-bar-fields > :not\(button\),[^]*?flex: 0 1 9rem;/);
  assert.match(css, /\.learning-filter-date\s*\{\s*margin-left: auto;/);
  assert.match(css, /\.learning-filter-display-start \.column-visibility-menu\s*\{\s*left: 0;\s*right: auto;\s*max-width: min\(100%, calc\(100vw - 2rem\)\);/);
  assert.match(css, /@media \(max-width: 639px\)[^]*\.learning-filter-search\s*\{\s*flex: 1 1 100%;\s*max-width: 100%;/);
  for (const file of ['features/enrollments/components/EnrollmentFilterBar.tsx', 'features/students/pages/StudentsPage.tsx', 'features/students/pages/JlptAttendanceReportPage.tsx', 'features/attendance/pages/TeacherStudentInfoPage.tsx']) {
    assert.match(source(file), /className="learning-filter-search/);
  }
});

test('learning status options separate the six Kaiwa states from the JLPT activity states', () => {
  const { getLearningStatusOptions, normalizeLearningStatus } = req('./src/lib/learning-status-filter.ts');
  assert.equal(getLearningStatusOptions('KAIWA').length, 6);
  assert.deepEqual(getLearningStatusOptions('JLPT').map(option => option.label), ['Active', 'Deactive']);
  assert.equal(normalizeLearningStatus('JLPT', 'Deative'), 'DEACTIVE');
  assert.equal(normalizeLearningStatus('JLPT', 'STUDYING'), '');
  assert.equal(normalizeLearningStatus('KAIWA', 'ACTIVE'), '');
});

test('range control keeps one input by default and adds an arrow and a second input in range mode', () => {
  const { BoundedFilterField, FilterRangeField } = req('./src/components/common/FilterRangeField.tsx');
  const exact = renderToStaticMarkup(React.createElement(BoundedFilterField, {
    label: 'Ngày học', from: '', to: '', onChange() {},
  }));
  assert.equal((exact.match(/<input\b/g) || []).length, 1);
  assert.match(exact, /value="EXACT" selected="">Bằng/);
  const range = renderToStaticMarkup(React.createElement(FilterRangeField, {
    label: 'Số buổi', type: 'number', operator: 'RANGE', value: '0', end: '10',
    onOperatorChange() {}, onChange() {}, onEndChange() {},
  }));
  assert.equal((range.match(/<input\b/g) || []).length, 2);
  assert.match(range, /value="RANGE" selected="">Từ … đến/);
  assert.match(range, /<input[^>]*value="0"[^]*<svg[^]*<input[^>]*value="10"/);
});
