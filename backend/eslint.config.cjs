const js = require('@eslint/js');
const typescript = require('@typescript-eslint/eslint-plugin');
const globals = require('globals');
const { defineConfig, globalIgnores } = require('eslint/config');

module.exports = defineConfig(
  globalIgnores(['dist/', 'coverage/', 'uploads/', 'out/']),
  {
    files: ['**/*.{js,cjs,ts}'],
    extends: [js.configs.recommended],
    languageOptions: { globals: globals.node },
  },
  {
    files: ['**/*.ts'],
    extends: [typescript.configs['flat/recommended']],
  },
  {
    files: ['**/__tests__/**/*.ts', 'jest.setup.js'],
    languageOptions: { globals: globals.jest },
  },
);
