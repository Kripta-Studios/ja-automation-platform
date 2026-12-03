import eslint from '@eslint/js';
import prettier from 'eslint-config-prettier';
import svelte from 'eslint-plugin-svelte';
import tseslint from 'typescript-eslint';

/*
 * Svelte 5 trims whitespace at the start and end of a tag or block, so a separator
 * such as "{a}{#if b} · {b}{/if}" loses its space. The portal writes that space as an
 * explicit {' '} (tests/regression/copy-separators-plurals.test.ts enforces it). The
 * upstream svelte/no-useless-mustaches rule flags those mustaches although removing
 * them changes the rendered text; this wrapper keeps the rule for every other string
 * literal and lets through only literals that start or end with whitespace.
 */
const uselessMustaches = svelte.rules['no-useless-mustaches'];
const whitespaceEdgedLiteral = /^(['"`])(\s[^]*|[^]*\s)\1$/u;
const localSvelte = {
  rules: {
    'no-useless-mustaches': {
      meta: uselessMustaches.meta,
      create(context) {
        const filtered = Object.create(context, {
          report: {
            value(descriptor) {
              const expression = descriptor.node?.expression;
              if (
                expression &&
                whitespaceEdgedLiteral.test(context.sourceCode.getText(expression))
              )
                return;
              context.report(descriptor);
            },
          },
        });
        return uselessMustaches.create(filtered);
      },
    },
  },
};

export default tseslint.config(
  {
    ignores: [
      '**/.next/**',
      '**/.svelte-kit/**',
      '**/.tmp/**',
      '**/build/**',
      '**/deployment/jobs-build/**',
      '**/node_modules/**',
    ],
  },
  eslint.configs.recommended,
  ...tseslint.configs.recommended,
  ...svelte.configs['flat/recommended'],
  prettier,
  {
    plugins: { 'local-svelte': localSvelte },
    rules: {
      'svelte/no-useless-mustaches': 'off',
      'local-svelte/no-useless-mustaches': 'error',
    },
  },
  {
    languageOptions: {
      parserOptions: { parser: tseslint.parser, extraFileExtensions: ['.svelte'] },
    },
    rules: {
      'no-undef': 'off',
      'no-useless-escape': 'off',
      '@typescript-eslint/no-unused-expressions': 'off',
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_' },
      ],
      'svelte/no-at-html-tags': 'off',
      'svelte/no-navigation-without-resolve': 'off',
      'svelte/require-each-key': 'off',
    },
  },
);
