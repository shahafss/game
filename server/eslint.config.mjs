import js from "@eslint/js"
import tseslint from "typescript-eslint"
import prettierConfig from "eslint-config-prettier"

// Server import boundary (Constitution I 2.1.0, research R1): the server may import values and
// types from the client's pure shared folders @/types/* and @/data/* (through the synced copy in
// src/shared), and nothing else from the client tree. Accepted limit: dynamic import() is not
// checked by this rule.
const RELATIVE_SRC_MESSAGE =
  "Import shared rules through @/types or @/data, never by relative path into src/."

// The relative-path rule is anchored to the folder depth of the files it applies to, because a
// path like ../../src/ is the client tree from server/src/<folder>/ but the server's own tree
// from server/test/helpers/. If a folder is added at a new depth, it needs its own block below.
function boundaryOptions(relativeSrcRegex) {
  return {
    paths: [
      { name: "vue", message: "Server code must not import Vue (Constitution I)." },
      { name: "phaser", message: "Server code must not import Phaser (Constitution I)." },
    ],
    patterns: [
      {
        // Every @/ import except @/types/* and @/data/* (a regex, because gitignore-style
        // negation in `group` cannot re-include a child of an excluded folder).
        regex: "^@/(?!(types|data)/)",
        message: "Server code may only import from @/types and @/data (research R1).",
      },
      { regex: relativeSrcRegex, message: RELATIVE_SRC_MESSAGE },
    ],
  }
}

// From server/src/** (any depth) any ../…/src/ path leaves the server tree.
const RELATIVE_SRC_REGEX = "^(\\.\\./)+src/"

export default tseslint.config(
  {
    ignores: [
      "dist/**",
      "node_modules/**",
      "coverage/**",
      "drizzle/**",
      // Generated copy of the client's src/types and src/data (scripts/sync-shared.mjs).
      "src/shared/**",
    ],
  },

  js.configs.recommended,
  ...tseslint.configs.recommended,
  prettierConfig,

  {
    rules: {
      "@typescript-eslint/no-explicit-any": "error",
      "@typescript-eslint/consistent-type-imports": [
        "error",
        { prefer: "type-imports", fixStyle: "separate-type-imports" },
      ],
      "@typescript-eslint/no-import-type-side-effects": "error",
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

      // Only @/types and @/data from the client tree, no relative reach into src/, no Vue or Phaser.
      "no-restricted-imports": "off",
      "@typescript-eslint/no-restricted-imports": ["error", boundaryOptions(RELATIVE_SRC_REGEX)],
    },
  },

  // server/test/*.ts and server/test-pg/*.ts: the client tree is ../../src/, the server's own is
  // ../src/.
  {
    files: ["test/*.ts", "test-pg/*.ts"],
    rules: {
      "@typescript-eslint/no-restricted-imports": ["error", boundaryOptions("^\\.\\./\\.\\./src/")],
    },
  },

  // server/test/<folder>/*.ts and server/test-pg/<folder>/*.ts: the client tree is ../../../src/.
  {
    files: ["test/*/*.ts", "test-pg/*/*.ts"],
    rules: {
      "@typescript-eslint/no-restricted-imports": [
        "error",
        boundaryOptions("^\\.\\./\\.\\./\\.\\./src/"),
      ],
    },
  }
)
