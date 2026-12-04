// https://docs.expo.dev/guides/using-eslint/
const { defineConfig } = require('eslint/config');
const expoConfig = require('eslint-config-expo/flat');

module.exports = defineConfig([
  expoConfig,
  {
    // Edge Functions and database tests run on Deno and are checked with `deno check` / `deno test`.
    ignores: ['dist/*', 'supabase/**'],
  },
]);
