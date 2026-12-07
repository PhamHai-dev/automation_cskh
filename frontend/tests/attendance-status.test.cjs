const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const assert = require('node:assert/strict');
const ts = require('typescript');
const React = require('react');
const { renderToStaticMarkup } = require('react-dom/server');
const root = path.resolve(process.cwd(), 'src/features/classes/components');
const read = name => fs.readFileSync(path.join(root, name), 'utf8');
const source = read('AttendanceStatusStack.tsx');
const compiled = { exports: {} };
const js = ts.transpileModule(source, { compilerOptions: { jsx: ts.JsxEmit.React, module: ts.ModuleKind.CommonJS, esModuleInterop: true } }).outputText;
const Dropdown = () => null;
new Function('require', 'module', 'exports', js)(name => name === 'react' ? React : { AttendanceStatusDropdown: Dropdown }, compiled, compiled.exports);
const Stack = compiled.exports.AttendanceStatusStack;
const monthly = { exports: {} };
const monthlyJs = ts.transpileModule(read('AttendanceCellBadge.tsx'), {
  compilerOptions: { jsx: ts.JsxEmit.React, module: ts.ModuleKind.CommonJS, esModuleInterop: true },
}).outputText;
new Function('require', 'module', 'exports', monthlyJs)(require, monthly, monthly.exports);
const { AttendanceSideStatus, MonthlyAttendanceCell, AttendanceMatrixLegendBar } = monthly.exports;

test('quick read-only attendance shows only the selected side, with a dash for an empty status', () => {
  const sessions = [{ id: 101 }, { id: 102 }];
  const status = { 101: { teacher_status: 'ATTENDED', cs_status: 'ABSENT_APPROVED_A' } };
  const render = side => renderToStaticMarkup(React.createElement(AttendanceSideStatus, {
    sessions, readStatus: session => status[session.id]?.[side],
  }));
  const teacher = render('teacher_status');
  const care = render('cs_status');
  assert.match(teacher, /Ca 1.*1 · Có mặt.*Ca 2.*—/);
  assert.doesNotMatch(teacher, /Nghỉ phép|Chưa chấm|button/);
  assert.match(care, /Ca 1.*A · Nghỉ phép.*Ca 2.*—/);
  assert.doesNotMatch(care, /Có mặt|Chưa chấm|button/);
  const empty = renderToStaticMarkup(React.createElement(AttendanceSideStatus, { sessions: [], readStatus: () => null }));
  assert.match(empty, />—</);
});
function selectors(props) {
  const found = [];
  function visit(node) {
    if (!node || typeof node !== 'object') return;
    if (node.type === Dropdown) found.push(node.props);
    React.Children.forEach(node.props?.children, visit);
  }
  visit(Stack(props));
  return found;
}
const base = { id: 'student-11', studentName: 'Học viên', sessions: [], readStatus: () => null, onSelect() {}, onDelete() {} };

test('empty row exposes an unmarked selector and does not create anything until a status is chosen', () => {
  const calls = [];
  const [add] = selectors({ ...base, onSelect: (...args) => calls.push(args) });
  assert.equal(add.value, undefined);
  assert.equal(add.emptyLabel, '-');
  assert.equal(calls.length, 0);
  add.onChange(null);
  assert.equal(calls.length, 0);
  add.onChange('ATTENDED');
  assert.deepEqual(calls, [[undefined, 1, 'ATTENDED']]);
});

test('minus deletes exactly the selected student session via its scoped callback', () => {
  const session = { id: 101 };
  const deleted = [];
  const [marked] = selectors({ ...base, sessions: [session], readStatus: () => 'ATTENDED', onDelete: value => deleted.push(value) });
  marked.onChange(null);
  assert.deepEqual(deleted, [session]);
});

test('deleted/unmarked rows disappear and + reuses their shared session rather than creating duplicates', () => {
  const sessions = [{ id: 101 }, { id: 102 }];
  const calls = [];
  const controls = selectors({ ...base, sessions, readStatus: session => session.id === 102 ? 'LEAVE_B' : null, onSelect: (...args) => calls.push(args) });
  assert.equal(controls.length, 2);
  assert.equal(controls[0].value, 'LEAVE_B');
  controls[1].onChange('TECH_ERROR_E');
  assert.deepEqual(calls, [[sessions[0], 1, 'TECH_ERROR_E']]);
});

test('both entry views share the stack without role-specific dropdown branches', () => {
  for (const name of ['../pages/ClassesPage.tsx', 'AttendanceMatrix.tsx']) assert.match(read(name), /<AttendanceStatusStack/);
});

test('dropdown uses six canonical colored statuses plus minus and no icons', () => {
  const dropdown = read('AttendanceStatusDropdown.tsx');
  assert.match(dropdown, /Object\.entries\(ATTENDANCE_CODE_CONFIG\)/);
  assert.ok(dropdown.includes("emptyLabel = '-'"));
  assert.ok(dropdown.includes('selectedOption?.label ?? emptyLabel'));
  assert.match(dropdown, /config\.solidBg/);
  assert.match(dropdown, /config\.solidText/);
  assert.match(dropdown, /<span>-<\/span>/);
  assert.doesNotMatch(dropdown, /lucide-react|<Check|<ChevronDown|<Trash2|<Plus|<span>Xóa/);
  assert.match(read('attendance-status.css'), /width: max-content/);
});

test('marked status has one plus selector beside it, not a separate unmarked row', () => {
  const session = { id: 101 };
  const props = { ...base, sessions: [session], readStatus: () => 'ATTENDED' };
  const controls = selectors(props);
  assert.equal(controls.length, 2);
  assert.equal(controls[1].emptyLabel, '+');
  const stack = Stack(props);
  const row = React.Children.toArray(stack.props.children)[0];
  const statusLine = React.Children.toArray(row.props.children)[0];
  const siblings = React.Children.toArray(statusLine.props.children).filter(child => child.type === Dropdown);
  assert.equal(siblings.length, 2);
  assert.equal(siblings[0].props.value, 'ATTENDED');
  assert.equal(siblings[1].props.emptyLabel, '+');
});

test('monthly cells show the same dash for no session, a shared unmarked session, and a cleared mark', () => {
  const props = { studentName: 'An', dateLabel: '1/12/2026', onOpenSession() {} };
  const renderCell = (sessions, getAttendance = () => undefined) =>
    renderToStaticMarkup(React.createElement(MonthlyAttendanceCell, { ...props, sessions, getAttendance }));
  const empty = renderCell([]);
  const sessions = [{ id: 501 }, { id: 502 }];
  assert.match(empty, /Chưa điểm danh[^>]*>–<\/span>/);
  assert.doesNotMatch(empty, /<button/);
  assert.equal(renderCell(sessions), empty);
  assert.equal(renderCell(sessions, () => ({ status: 'ATTENDED', reconciliation_state: 'PENDING_CS' })), empty);
});

test('monthly cells keep each marked session number, and teachers only see their side', () => {
  const sessions = [{ id: 501 }, { id: 502 }];
  const props = {
    sessions,
    studentName: 'An',
    dateLabel: '1/12/2026',
    getAttendance: (session) => session.id === 502 ? { cs_status: 'LEAVE_B' } : undefined,
  };
  const opened = [];
  const cell = MonthlyAttendanceCell({ ...props, onOpenSession: (number) => opened.push(number) });
  const [badge] = React.Children.toArray(cell.props.children);
  badge.props.onClick();
  assert.deepEqual(opened, [2]);
  const staff = renderToStaticMarkup(cell);
  assert.match(staff, />C2:<\/span>/);
  assert.match(staff, />CS:B<\/span>/);
  assert.doesNotMatch(staff, />C1:<\/span>/);
  const teacher = renderToStaticMarkup(React.createElement(MonthlyAttendanceCell, { ...props, teacherOnlyView: true }));
  assert.doesNotMatch(teacher, /CS:B|<button/);
});

test('monthly history keeps access to notes without displaying a mark for the session', () => {
  const session = { id: 501 };
  const html = renderToStaticMarkup(React.createElement(MonthlyAttendanceCell, {
    sessions: [session],
    studentName: 'An',
    dateLabel: '1/12/2026',
    getAttendance: () => ({ lesson_topic: 'Bài 1', status: 'ATTENDED' }),
    onOpenSession() {},
  }));
  assert.match(html, /<button/);
  assert.match(html, /Bài 1/);
  assert.match(html, />–<\/span>/);
});

test('monthly status legend keeps the reconciliation filters and removes the unmarked states and code key', () => {
  const selected = [];
  const legend = AttendanceMatrixLegendBar({ activeFilter: 'CONFLICT', onFilterChange: (filter) => selected.push(filter) });
  const buttons = React.Children.toArray(legend.props.children).filter((child) => child.type === 'button');
  const conflict = buttons.find((button) => button.props['aria-pressed']);
  conflict.props.onClick();
  assert.deepEqual(selected, ['ALL']);
  assert.equal(buttons.length, 5);
  const html = renderToStaticMarkup(legend);
  assert.match(html, /Trạng thái ô điểm danh/);
  assert.match(html, /Hai bên lệch/);
  assert.doesNotMatch(html, /Chưa tạo ca|Đã mở ca|Mã kết quả/);
});
