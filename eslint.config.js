import js from "@eslint/js"
import tseslint from "typescript-eslint"
import prettierConfig from "eslint-config-prettier"

export default tseslint.config(
  // Ignore build output and generated directories
  {
    ignores: ["dist/**", "node_modules/**", "coverage/**", "cypress/**"],
  },

  // Base JS recommended
  js.configs.recommended,

  // TypeScript recommended (no type-checked — fast, no project ref needed)
  ...tseslint.configs.recommended,

  // Disable all formatting rules that Prettier owns
  prettierConfig,

  // Project-wide rule overrides
  {
    rules: {
      // ---------- TypeScript ----------
      "@typescript-eslint/no-explicit-any": "error",

      // Prefer `import type` for type-only imports (autofixable)
      "@typescript-eslint/consistent-type-imports": [
        "error",
        {
          prefer: "type-imports",
          fixStyle: "separate-type-imports", // keeps value and type imports in separate statements
        },
      ],

      // Disallow inline `import { type Foo }` — must use top-level `import type`
      "@typescript-eslint/no-import-type-side-effects": "error",

      // Unused variables — turn off base rule, use TS-aware version
      "no-unused-vars": "off",
      "@typescript-eslint/no-unused-vars": [
        "error",
        {
          args: "all",
          argsIgnorePattern: "^_",
          varsIgnorePattern: "^_",
          caughtErrorsIgnorePattern: "^_",
        },
      ],

      // Warn on non-null assertions — common footgun with Phaser APIs
      "@typescript-eslint/no-non-null-assertion": "warn",

      // ---------- General ----------
      "no-console": "off",
    },
  }
)
