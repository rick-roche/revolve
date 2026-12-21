/** @type {import("jest").Config} */
module.exports = {
  preset: "jest-expo",
  testMatch: ["<rootDir>/tests/component/**/*.test.ts?(x)"],
  collectCoverageFrom: [
    "app/**/*.{ts,tsx}",
    "src/**/*.{ts,tsx}",
    "!src/**/*.test.{ts,tsx}",
    "!src/**/*.test-d.ts",
    "!src/**/__tests__/**",
  ],
  coverageDirectory: "coverage/components",
  coverageReporters: ["text", "html", "json-summary"],
  coverageThreshold: {
    global: { statements: 27, branches: 25, functions: 25, lines: 29 },
  },
};
