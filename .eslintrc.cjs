/**
 * STEA VPN ESLint configuration — non-interactive.
 *
 * Uses eslint-config-next (Next.js built-in), which supports TypeScript,
 * React, and App Router files.  No extra style rules; safety only.
 */
module.exports = {
  root: true,
  extends: ['next/core-web-vitals'],
  ignorePatterns: [
    '.next/',
    'out/',
    'node_modules/',
    '.firebase/',
    'backups/',
    'public/',
    'next-env.d.ts',
    'tsconfig.tsbuildinfo',
    'docs/',
  ],
  overrides: [
    {
      files: ['services/master-api/**/*.js', 'scripts/**/*.js', 'server.js'],
      env: { node: true, es2022: true },
      parserOptions: { ecmaVersion: 'latest', sourceType: 'script' },
      rules: {
        'no-console': 'off',
        'no-unused-vars': ['warn', { argsIgnorePattern: '^_', varsIgnorePattern: '^_', caughtErrorsIgnorePattern: '^_' }],
        'no-undef': 'error',
        'prefer-const': 'warn',
      },
    },
    {
      files: ['app/**/*.{ts,tsx}', 'components/**/*.{ts,tsx}', 'lib/**/*.{ts,tsx}'],
      rules: {
        // Next/core-web-vitals already enables TS rules. Keep silence on strict unused.
        'prefer-const': 'warn',
      },
    },
  ],
  rules: {
    '@next/next/no-img-element': 'off',
    'react/no-unescaped-entities': 'off',
    'react-hooks/exhaustive-deps': 'warn',
  },
};
