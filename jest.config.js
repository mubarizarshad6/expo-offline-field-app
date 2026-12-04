/** @type {import('jest').Config} */
const moduleNameMapper = { '^@/(.*)$': '<rootDir>/src/$1' };

module.exports = {
  projects: [
    {
      // Sync engine, local store, domain rules: plain Node with the real SQLite engine.
      displayName: 'logic',
      testEnvironment: 'node',
      testMatch: ['<rootDir>/src/**/*.test.ts'],
      transform: { '\\.[jt]sx?$': ['babel-jest', { presets: ['babel-preset-expo'] }] },
      moduleNameMapper,
    },
    {
      // React Native components and screens, rendered with React Native Testing Library.
      displayName: 'ui',
      preset: 'jest-expo',
      testMatch: ['<rootDir>/src/**/*.test.tsx'],
      setupFilesAfterEnv: ['<rootDir>/src/test-utils/setupUi.ts'],
      moduleNameMapper,
    },
    {
      // The real Postgres migration on PGlite: RLS, grants, apply_job_mutation.
      displayName: 'db',
      testEnvironment: 'node',
      testMatch: ['<rootDir>/supabase/tests/**/*.test.ts'],
      transform: { '\\.[jt]sx?$': ['babel-jest', { presets: ['babel-preset-expo'] }] },
      transformIgnorePatterns: ['/node_modules/(?!@electric-sql)'],
      moduleNameMapper,
    },
  ],
};
