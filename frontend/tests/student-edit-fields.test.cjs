const fs = require('node:fs');
const test = require('node:test');
const assert = require('node:assert/strict');
const ts = require('typescript');

require.extensions['.ts'] = (module, filename) => {
  const output = ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  });
  module._compile(output.outputText, filename);
};

const { getChangedStudentFields, getStudentEditFields, studentFieldKey } =
  require('../src/features/students/utils/student-edit-fields.ts');

const studentFor = (program_type) => ({
  id: 1, full_name: 'Học viên mẫu', parent_phone: '0123456789', zalo_uid: 'zalo',
  enrollments: [{
    id: 2, program_type, status: 'STUDYING', package: { code: 'PKG1' },
    program_metadata: { active_state: 'Active', kaiwa_class_name: 'Lớp cũ\nLớp mới', learning_source: 'Giới thiệu' },
  }],
});

const names = (fields) => fields.map(({ field }) => studentFieldKey(field));

test('shows only columns of the edited enrollment, with the program-specific package and status labels', () => {
  const kaiwa = getStudentEditFields(studentFor('KAIWA'), []);
  const jlpt = getStudentEditFields(studentFor('JLPT'), []);
  const label = (fields, key) => fields.find(({ field }) => studentFieldKey(field) === key)?.label;
  assert.equal(label(kaiwa, 'package_code'), 'Mã gói học');
  assert.equal(label(kaiwa, 'level'), 'Gói học');
  assert.equal(label(kaiwa, 'course_teacher_type'), 'Mô hình GV');
  assert.equal(label(jlpt, 'package_code'), 'Gói học');
  assert.equal(label(jlpt, 'course_code'), 'Mã gói học');
  assert.equal(label(jlpt, 'active_state'), 'Tình trạng tài khoản');
  assert.equal(label(jlpt, 'status'), 'Trạng thái');
  assert.equal(label(kaiwa, 'active_state'), undefined);
  assert.equal(label(jlpt, 'course_teacher_type'), undefined);
  assert.equal(label(jlpt, 'account_created_at'), undefined);
  for (const outsideColumn of ['parent_phone', 'school', 'zalo_uid', 'line_uid', 'note', 'external_remaining_sessions']) {
    assert.equal(label(kaiwa, outsideColumn), undefined);
    assert.equal(label(jlpt, outsideColumn), undefined);
  }
});

test('keeps the Kaiwa class code derived and filters unchanged, read-only and unrelated values out of the save', () => {
  const fields = getStudentEditFields(studentFor('KAIWA'), [], 'Lớp cũ\nLớp thêm\n');
  const code = fields.find(({ field }) => field.column === 'class_code')?.field;
  assert.equal(code.value, 'Lớp thêm');
  assert.equal(code.readOnly, true);
  assert.deepEqual(names(getChangedStudentFields(fields, {})), []);
  assert.deepEqual(names(getChangedStudentFields(fields, {
    class_code: 'Không ghi', full_name: 'Học viên mẫu', parent_phone: '0000',
    learning_source: '', kaiwa_class_name: 'Lớp cũ\nLớp thêm',
  })), ['learning_source', 'kaiwa_class_name']);
});
