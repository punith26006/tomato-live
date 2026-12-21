module.exports = {
  testEnvironment: 'node',
  testMatch: ['<rootDir>/test/**/*.test.ts'],
  testTimeout: 20_000,
  transform: { '^.+\\.tsx?$': ['ts-jest', { tsconfig: { rootDir: '.', isolatedModules: true } }] }
};
