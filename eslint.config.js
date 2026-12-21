const expo = require("eslint-config-expo/flat");

module.exports = [
  ...expo,
  {
    ignores: ["node_modules/**", ".expo/**", "coverage/**"],
  },
  {
    rules: {
      "no-debugger": "error",
      "no-unsafe-finally": "error",
      "no-constant-binary-expression": "error",
    },
  },
  {
    files: ["src/domain/**/*.{ts,tsx}"],
    rules: {
      "no-restricted-imports": ["error", {
        patterns: [
          "react", "react-native", "expo", "expo-*", "node:*",
          "src/database", "src/database/**", "src/providers", "src/providers/**",
          "src/components", "src/components/**", "src/features", "src/features/**", "app", "app/**"
        ]
      }]
    }
  },
  {
    files: ["src/components/**/*.{ts,tsx}", "src/features/**/*.{ts,tsx}", "app/**/*.{ts,tsx}"],
    rules: {
      "no-restricted-imports": ["error", {
        patterns: ["src/providers", "src/providers/**", "../providers/**", "../../providers/**", "src/database", "src/database/**", "../database/**", "../../database/**"]
      }]
    }
  }
];
