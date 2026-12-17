import coreWebVitals from 'eslint-config-next/core-web-vitals'
import typescriptRules from 'eslint-config-next/typescript'

/**
 * Next 16 removed `next lint` and the `eslint` key in next.config.ts, so ESLint is configured
 * here in flat config and run directly. eslint-config-next 16 ships flat config natively, so no
 * eslintrc compatibility shim is needed.
 */
const config = [
  {
    ignores: [
      '.next/**',
      'node_modules/**',
      'next-env.d.ts',
      // The v1 prototype and the v2 mockup are kept as audit evidence, not maintained.
      'src/**',
      'mockups/**',
      'docs/**',
    ],
  },
  ...coreWebVitals,
  ...typescriptRules,
  {
    // The service worker runs in a worker global scope, not the browser's.
    files: ['public/sw.js'],
    languageOptions: {
      globals: {
        self: 'readonly',
        clients: 'readonly',
        fetch: 'readonly',
        atob: 'readonly',
        URL: 'readonly',
      },
    },
  },
]

export default config
