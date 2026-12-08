import type { Config } from 'jest';
import { pathsToModuleNameMapper } from 'ts-jest';
import ts from 'typescript';

// Path aliases (e.g. the ones added by `nest g library`) live in tsconfig.json,
// so they are read from there instead of being duplicated here.
const { config: tsconfig } = ts.readConfigFile(
  './tsconfig.json',
  ts.sys.readFile,
);
const paths = tsconfig?.compilerOptions?.paths ?? {};

const config: Config = {
  moduleFileExtensions: ['js', 'json', 'ts'],
  rootDir: '.',
  testRegex: '.*\\.spec\\.ts$',
  transform: {
    '^.+\\.(t|j)s$': 'ts-jest',
  },
  moduleNameMapper: pathsToModuleNameMapper(paths, { prefix: '<rootDir>/' }),
  collectCoverageFrom: [
    'src/**/*.(t|j)s',
    'libs/**/*.(t|j)s',
    'apps/**/*.(t|j)s',
    '!**/main.ts',
    '!**/*.module.ts',
    '!**/migrations/**',
    // HTTP wiring is behavior-tested by test:integration, not merged into unit coverage.
    '!**/*.controller.ts',
    '!**/dto/**',
    '!**/*.decorator.ts',
    '!**/index.ts',
    // Enum declarations have no domain behavior to measure.
    '!**/*.enum.ts',
    // Real DataSource transaction/row-lock behavior is covered in test:integration.
    '!**/typeorm-wallet-transaction.runner.ts',
    '!**/typeorm-admin-config-transaction.runner.ts',
    '!**/typeorm-refund-request-transaction.runner.ts',
    '!**/*.entity.ts',
    '!**/scripts/**',
    '!**/*.tokens.ts',
    '!**/data-source.ts',
  ],
  coverageThreshold: {
    global: {
      lines: 70,
    },
  },
  coverageDirectory: './coverage',
  testEnvironment: 'node',
};

export default config;
