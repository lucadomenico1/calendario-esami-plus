'use strict';

/** Configurazione ESLint (flat config). Eseguibile con: npm run lint */
const rules = {
    'no-undef': 'error',
    'no-unused-vars': ['error', { args: 'none', caughtErrors: 'none' }],
    'no-var': 'error',
    'prefer-const': 'error',
    'eqeqeq': ['error', 'always'],
    'no-implicit-globals': 'error'
};

const browser = {
    window: 'readonly', document: 'readonly', navigator: 'readonly', localStorage: 'readonly',
    console: 'readonly', fetch: 'readonly', URL: 'readonly', atob: 'readonly',
    setTimeout: 'readonly', clearTimeout: 'readonly', setInterval: 'readonly', self: 'readonly'
};

const node = { require: 'readonly', module: 'writable', __dirname: 'readonly', process: 'readonly', console: 'readonly' };

module.exports = [
    { ignores: ['node_modules/**', 'tests/fixtures/**'] },
    {
        files: ['app.js', 'parser.js'],
        languageOptions: { ecmaVersion: 2022, sourceType: 'script', globals: Object.assign({ module: 'writable' }, browser) },
        rules
    },
    {
        files: ['sw.js'],
        languageOptions: {
            ecmaVersion: 2022,
            sourceType: 'script',
            globals: { self: 'readonly', caches: 'readonly', fetch: 'readonly', URL: 'readonly' }
        },
        // Il service worker ha un proprio scope globale: le funzioni top-level sono corrette.
        rules: Object.assign({}, rules, { 'no-implicit-globals': 'off' })
    },
    {
        files: ['eslint.config.js', 'scripts/**/*.js', 'tests/**/*.js'],
        languageOptions: { ecmaVersion: 2022, sourceType: 'commonjs', globals: node },
        rules
    }
];
