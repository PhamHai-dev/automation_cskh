const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const assert = require('node:assert/strict');
const ts = require('typescript');
const React = require('react');
const { renderToStaticMarkup } = require('react-dom/server');
const root = path.join(__dirname, '../src/features/classes');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
const moduleSource = ts.transpileModule(read('utils/jlpt-inline-rules.ts'), { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText;
const compiled = { exports: {} };
new Function('module', 'exports', moduleSource)(compiled, compiled.exports);
const { isJlptTeacherAbsent, jlptInlinePatch } = compiled.exports;

test('all five teacher absence statuses lock criteria without treating an empty status as absent', () => {
  for (const status of ['ABSENT_APPROVED_A', 'LEAVE_B', 'ABSENT_UNAPPROVED_C', 'TEACHER_ABSENT_D', 'TECH_ERROR_E']) assert.equal(isJlptTeacherAbsent(status), true);
  for (const status of ['ATTENDED', null, undefined]) assert.equal(isJlptTeacherAbsent(status), false);
});
test('rating blanks clear only their field; valid A/B/C ratings are preserved', () => {
  for (const field of ['preparation_rating', 'attitude_rating']) {
    for (const value of ['A', 'B', 'C']) assert.deepEqual(jlptInlinePatch(field, value), { field, value });
    assert.deepEqual(jlptInlinePatch(field, ''), { field, value: null });
    assert.throws(() => jlptInlinePatch(field, 'D'));
  }
});
test('homework false and null are distinct', () => {
  assert.equal(jlptInlinePatch('homework_completed', 'false').value, false);
  assert.equal(jlptInlinePatch('homework_completed', 'true').value, true);
  assert.equal(jlptInlinePatch('homework_completed', '').value, null);
  assert.throws(() => jlptInlinePatch('homework_completed', 'yes'));
});
test('scores accept zero, positive integers and clear; reject negative, fractions, nonnumbers and unsafe integers', () => {
  for (const [raw, value] of [['', null], [' ', null], ['0', 0], ['23', 23]]) assert.deepEqual(jlptInlinePatch('test_correct_answers', raw), { field: 'test_correct_answers', value });
  for (const raw of ['-1', '1.5', 'abc', 'Infinity', '9007199254740992']) assert.throws(() => jlptInlinePatch('test_correct_answers', raw));
});
test('both quick attendance views render inline columns, not a standalone modal', () => {
  const page = read('pages/ClassesPage.tsx');
  const matrix = read('components/AttendanceMatrix.tsx');
  for (const source of [page, matrix]) {
    assert.match(source, /<JlptLearningHeaders/);
    assert.match(source, /<JlptLearningColumns/);
    assert.match(source, /attendanceForSession=/);
  }
  assert.equal((page.match(/<JlptLearningColumns/g) || []).length, 2);
  assert.doesNotMatch(page, /JlptLearningGrid|open-jlpt-learning-|setJlptLearningClass/);
});
test('attendance test score column uses the requested label without changing its data field', () => {
  const source = read('components/JlptLearningColumns.tsx');
  assert.match(source, /field: 'test_correct_answers', label: 'Điểm kiểm tra', hint: 'Bài kiểm tra'/);
  assert.doesNotMatch(source, /Số câu đúng/);
});
test('inline controls deduplicate session reads and never create attendance/session records', () => {
  const source = read('components/JlptLearningColumns.tsx');
  assert.match(source, /entries\.has\(key\) && !retry/);
  assert.match(source, /jlptLearningRecordsApi\.update\(classId, sessionId, ecId, patch\)/);
  assert.match(source, /readonly \|\| absent/);
  assert.match(source, /session\.status === 'CANCELLED'/);
  assert.match(source, /savingRef\.current/);
  assert.match(source, /store\.load\(classId, session\.id, true\)/);
  assert.doesNotMatch(source, /classSessionsApi|attendanceApi|bulkUpdate/);
});

test('eligible admin rows render editable criteria and a class mismatch explains disabled criteria', () => {
  const entries = new Map();
  const uiControl = (tag) => ({ children, options, ...props }) => React.createElement(tag, props, children);
  const modules = {
    react: { ...React, useContext: () => ({ entries, load() {} }) },
    '../../../components/ui/Input': { Input: uiControl('input') },
    '../../../components/ui/Select': { Select: uiControl('select') },
    '../../../components/ui/Button': { Button: ({ children }) => React.createElement('button', null, children) },
    '../api/jlpt-records.api': {},
    '../utils/jlpt-inline-rules': compiled.exports,
    './jlpt-learning-columns.css': {},
  };
  const js = ts.transpileModule(read('components/JlptLearningColumns.tsx'), { compilerOptions: {
    jsx: ts.JsxEmit.React, module: ts.ModuleKind.CommonJS, esModuleInterop: true,
  } }).outputText;
  const component = { exports: {} };
  new Function('require', 'module', 'exports', js)(name => modules[name] ?? require(name), component, component.exports);
  const render = (status, readonly = false) => {
    entries.set('10:31', { status, rows: status === 'ready' ? [{ enrollment_class_id: 23, learning_record: null }] : [] });
    return renderToStaticMarkup(React.createElement(component.exports.JlptLearningColumns, {
      classId: 10, enrollmentClassId: 23, sessions: [{ id: 31 }], enabled: true, readonly,
    }));
  };
  assert.equal((render('ready').match(/<(?:input|select)\b/g) || []).length, 4);
  assert.doesNotMatch(render('ready'), /disabled|Tải lại/);
  assert.equal((render('ready', true).match(/disabled=""/g) || []).length, 4);
  assert.match(render('class-program-mismatch'), /Lớp đang được gán Kaiwa/);
  assert.doesNotMatch(render('class-program-mismatch'), /Tải lại/);
  assert.equal((render('class-program-mismatch').match(/disabled=""/g) || []).length, 4);
  assert.equal((render('error').match(/Tải lại/g) || []).length, 1);
});

test('class view groups one-to-one and group models with the same parent/child hierarchy', () => {
  const page = read('pages/ClassesPage.tsx');
  const table = page.slice(page.indexOf('tableClasses.map((cls) =>'));
  assert.doesNotMatch(table, /\bisOneToOne\b|singleStudent/);
  assert.match(table, /data-row-kind="class"/);
  assert.match(table, /data-row-kind="student"/);
  assert.match(table, /aria-expanded=\{isExpanded\}/);
  assert.match(table, /\{isExpanded &&\s*\(students\.length === 0/);
  assert.match(table, /\{students\.length\} học viên/);
  assert.match(table, /renderQuickStatusCell\(cls, st, selectedDate\)/);
  assert.match(table, /enrollmentClassId=\{st\.enrollment_class_id\}/);
});
test('expand all includes one-to-one classes without mutating class model or student view', () => {
  const page = read('pages/ClassesPage.tsx');
  assert.match(page, /const allExpanded = filteredClasses\.every/);
  assert.match(page, /new Set\(filteredClasses\.map\(\(c\) => c\.id\)\)/);
  assert.doesNotMatch(page, /multiStudentClasses|Thu gọn lớp 1:n/);
  assert.match(page, /Thu gọn tất cả lớp/);
  assert.match(page, /displayMode === 'students'/);
});
