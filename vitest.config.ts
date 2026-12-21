import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["src/**/*.test.ts"],
    coverage: {
      provider: "v8",
      include: ["src/**/*.ts"],
      exclude: ["src/**/*.test.ts", "src/**/*.test-d.ts", "src/**/__tests__/**"],
      reportsDirectory: "coverage/unit",
      reporter: ["text", "html", "json-summary"],
      thresholds: { statements: 85, branches: 76, functions: 86, lines: 91 },
    },
  },
});
