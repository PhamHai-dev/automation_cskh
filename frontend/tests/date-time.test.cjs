const fs = require('node:fs');
const test = require('node:test');
const assert = require('node:assert/strict');
const ts = require('typescript');
require.extensions['.ts'] = (module, filename) => {
  module._compile(ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  }).outputText, filename);
};
const { formatBusinessDate, formatVietnamDateTime } = require('../src/lib/dateTime.ts');

test('business dates preserve the calendar day and pad day and month', () => {
  assert.equal(formatBusinessDate('2026-02-03'), '03/02/2026');
  assert.equal(formatBusinessDate('2026-12-17T00:00:00.000Z'), '17/12/2026');
});

test('Vietnamese timestamps roll over at midnight and omit seconds', () => {
  assert.equal(formatVietnamDateTime('2026-12-31T17:05:59Z'), '01/01/2027 00:05');
});
