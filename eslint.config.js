import js from '@eslint/js';
import globals from 'globals';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  { ignores: ['dist', 'node_modules', 'coverage'] },
  js.configs.recommended,
  ...tseslint.configs.strictTypeChecked,
  {
    languageOptions: {
      globals: globals.browser,
      parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname },
    },
  },
  // The engines run headless: no screen, no renderer, no map.
  {
    files: ['src/engines/**/*.ts'],
    rules: {
      'no-restricted-imports': ['error', {
        patterns: [{
          group: ['three', 'three/*', '**/ui/**', '**/render/**', '**/pages/**', '**/game/**', '**/layer-screens/**', '**/model/map/**'],
          message: 'Engine code must not import from UI, rendering or map code.',
        }],
      }],
    },
  },
  // Plain JS config files sit outside tsconfig, so lint them without type information.
  { files: ['**/*.js'], ...tseslint.configs.disableTypeChecked },
);
