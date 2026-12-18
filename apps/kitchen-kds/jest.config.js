const path = require('node:path');
const reactDir = path.dirname(require.resolve('react/package.json', { paths: [__dirname] }));

module.exports = {
  preset: '@react-native/jest-preset',
  setupFilesAfterEnv: ['<rootDir>/jest.setup.ts'],
  testMatch: ['<rootDir>/__tests__/**/*.test.(ts|tsx)', '<rootDir>/src/**/*.test.(ts|tsx)'],
  moduleNameMapper: {
    '^react$': reactDir,
    '^react/(.*)$': `${reactDir}/$1`,
    '^@/(.*)$': '<rootDir>/src/$1',
    '^(\\.{1,2}/.*)\\.js$': '$1',
  },
  transformIgnorePatterns: [
    'node_modules/(?!((jest-)?react-native|@react-native(-community)?|@react-navigation/.*|@shopify/flash-list|@notifee/react-native|@op-engineering/op-sqlite|react-native-vision-camera|@kitchenroof/shared-contracts))',
  ],
};
